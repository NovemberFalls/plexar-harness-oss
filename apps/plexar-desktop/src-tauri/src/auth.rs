//! Key validation against the rig's `GET /api/me`, per N54.
//!
//! The rig mints one `plx_...` key per user (portal Access home screen) and always answers
//! `/api/me` with 200; the response body, not the HTTP status, carries whether the key is
//! usable. `decide` is the pure decision over that parsed body so it can be unit-tested without
//! a network call; `check` performs the call and maps a transport failure to `CheckResult::
//! NetworkError` separately from a parsed decision.

use std::io::Read;
use std::time::Duration;

/// Outcome of applying the rig's stated policy to a parsed `/api/me` body.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    /// `authenticated: true` and the harness's API product ("llm") is satisfied.
    Valid,
    /// `authenticated: false` (revoked, paused, unknown, or no key — indistinguishable by design).
    Invalid,
    /// `authenticated: true` but `product_check == "enforced"` and `"llm"` is absent from `products`.
    NoApiProduct,
}

/// Outcome of calling `/api/me`: a parsed decision, or a transport failure (DNS, connection
/// refused, timeout) that carries no information about the key itself.
#[derive(Debug)]
pub enum CheckResult {
    Decision(Decision),
    NetworkError,
}

/// Local key-shape check before any network call: non-empty after trimming and prefixed
/// `plx_`. Never inspects key contents beyond the prefix.
pub fn key_looks_valid(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.starts_with("plx_") && trimmed.len() > "plx_".len()
}

/// Applies the rig's product-satisfaction rule: products are satisfied when `product_check !=
/// "enforced"`, or `"llm"` appears in `products`. `products: null` and a missing `product_check`
/// are treated as satisfied (nothing to enforce).
fn products_satisfied(body: &serde_json::Value) -> bool {
    let product_check = body.get("product_check").and_then(|v| v.as_str()).unwrap_or("not_applicable");
    if product_check != "enforced" {
        return true;
    }
    body.get("products")
        .and_then(|v| v.as_array())
        .is_some_and(|products| products.iter().any(|p| p.as_str() == Some("llm")))
}

/// Pure decision over a parsed `/api/me` body. `authenticated: false` always yields `Invalid`,
/// regardless of `products`.
pub fn decide(body: &serde_json::Value) -> Decision {
    let authenticated = body.get("authenticated").and_then(|v| v.as_bool()).unwrap_or(false);
    if !authenticated {
        return Decision::Invalid;
    }
    if !products_satisfied(body) {
        return Decision::NoApiProduct;
    }
    Decision::Valid
}

/// Calls `GET <base_url>/api/me` with `Authorization: Bearer <key>` and a 10 s timeout, and
/// maps the response to a `Decision`. Any transport failure (connection refused, timeout, TLS,
/// non-JSON body) is `CheckResult::NetworkError`; the rig itself never answers with a non-200
/// status for this endpoint, so a non-200 is treated the same as a transport failure.
pub fn check(base_url: &str, key: &str) -> CheckResult {
    let url = format!("{}/api/me", base_url.trim_end_matches('/'));
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .new_agent();
    let result = agent
        .get(&url)
        .header("Authorization", &format!("Bearer {key}"))
        .call();
    let mut response = match result {
        Ok(response) if response.status() == 200 => response,
        _ => return CheckResult::NetworkError,
    };
    let mut text = String::new();
    if response.body_mut().as_reader().read_to_string(&mut text).is_err() {
        return CheckResult::NetworkError;
    }
    match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(body) => CheckResult::Decision(decide(&body)),
        Err(_) => CheckResult::NetworkError,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    #[test]
    fn key_shape_requires_plx_prefix_and_body() {
        assert!(key_looks_valid("plx_abc123"));
        assert!(key_looks_valid("  plx_abc123  "));
        assert!(!key_looks_valid(""));
        assert!(!key_looks_valid("plx_"));
        assert!(!key_looks_valid("abc123"));
        assert!(!key_looks_valid("PLX_abc123"));
    }

    #[test]
    fn decide_authenticated_false_is_invalid_regardless_of_products() {
        let body = serde_json::json!({
            "authenticated": false,
            "products": ["llm"],
            "product_check": "enforced",
        });
        assert_eq!(decide(&body), Decision::Invalid);
    }

    #[test]
    fn decide_enforced_without_llm_is_no_api_product() {
        let body = serde_json::json!({
            "authenticated": true,
            "products": ["other"],
            "product_check": "enforced",
        });
        assert_eq!(decide(&body), Decision::NoApiProduct);
    }

    #[test]
    fn decide_enforced_with_llm_is_valid() {
        let body = serde_json::json!({
            "authenticated": true,
            "products": ["llm", "other"],
            "product_check": "enforced",
        });
        assert_eq!(decide(&body), Decision::Valid);
    }

    #[test]
    fn decide_not_enforced_is_valid_even_without_llm() {
        for check in ["not_applicable", "unmigrated"] {
            let body = serde_json::json!({
                "authenticated": true,
                "products": null,
                "product_check": check,
            });
            assert_eq!(decide(&body), Decision::Valid);
        }
    }

    #[test]
    fn decide_null_products_enforced_is_no_api_product() {
        let body = serde_json::json!({
            "authenticated": true,
            "products": null,
            "product_check": "enforced",
        });
        assert_eq!(decide(&body), Decision::NoApiProduct);
    }

    /// Binds an ephemeral local listener and answers exactly one request with `body` as a
    /// `200 application/json` response, then stops. Returns the port to point `check` at.
    fn serve_once_200(body: &'static str) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let port = listener.local_addr().expect("local addr").port();
        std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 1024];
                let _ = std::io::Read::read(&mut stream, &mut buf);
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        port
    }

    #[test]
    fn check_against_mock_server_200_valid() {
        let port = serve_once_200(r#"{"authenticated":true,"products":["llm"],"product_check":"enforced"}"#);
        let result = check(&format!("http://127.0.0.1:{port}"), "plx_test");
        assert!(matches!(result, CheckResult::Decision(Decision::Valid)));
    }

    #[test]
    fn check_against_mock_server_200_unauthenticated() {
        let port = serve_once_200(r#"{"authenticated":false,"products":null,"product_check":"not_applicable"}"#);
        let result = check(&format!("http://127.0.0.1:{port}"), "plx_test");
        assert!(matches!(result, CheckResult::Decision(Decision::Invalid)));
    }

    #[test]
    fn check_against_connection_refused_is_network_error() {
        // An ephemeral port that was bound and then immediately dropped is not listening.
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let port = listener.local_addr().expect("local addr").port();
        drop(listener);
        let result = check(&format!("http://127.0.0.1:{port}"), "plx_test");
        assert!(matches!(result, CheckResult::NetworkError));
    }
}
