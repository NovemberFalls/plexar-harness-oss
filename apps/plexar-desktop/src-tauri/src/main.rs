//! Plexar Harness desktop app.
//!
//! Shows a local loading page, starts `plexar-harness web --no-open --port 0` as a child process,
//! reads the `dsh web: <url>` line it prints, and navigates the window to that URL (the one-time
//! token in it signs the webview in). When the Host exits before printing a URL, the loading page
//! shows its last stderr line. Closing the app stops the Host and its child processes.
//!
//! The harness checkout is `PLEXAR_HARNESS_ROOT`, else the checkout this app was built from. Node
//! comes from PATH. `PLEXAR_HARNESS_KEY` and the other rig variables pass through. The Host is
//! spawned with `PLEXAR_DESKTOP=1` so its `plexarUpdate.restart()` Remote method is available.
//!
//! When the Host process exits with code 75, that is a restart request (`plexarUpdate.restart()`
//! after `plexarUpdate.apply()` reached `restart-required`): the app respawns the Host and
//! navigates the same window to its new `dsh web: <url>` line, instead of treating the exit as a
//! startup failure. Any other exit code keeps the existing failure/loading-page behavior.
//!
//! **Sign-in (N54).** The rig mints one `plx_...` key per user. Before spawning the Host,
//! `main` resolves a key from the Windows Credential Manager (service "Plexar Harness", user
//! "default", via the `keyring` crate); with none stored it falls back to the
//! `PLEXAR_HARNESS_KEY` process env (a developer convenience — signing in never writes that env
//! back to the keyring automatically, and the keyring is never written by anything but
//! `sign_in`). A stored or env key is validated against `/api/me` before the Host starts: valid
//! starts it directly, a network failure starts it anyway (offline tolerance; model calls will
//! surface their own errors), and an explicit invalid/no-product decision shows the sign-in card
//! instead of spinning forever. With no key at all, the loading page shows the sign-in card
//! immediately and the Host is not started. The resolved key reaches the Host only through that
//! child process's own env (`spawn_host_process`), never the app's own process env, and every
//! respawn (including the exit-75 restart path) reuses the same resolved key.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod auth;

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use tauri::{Manager, RunEvent, Url};

/// Host exit code that means "restart me", per the pinned desktop-restart contract.
const RESTART_EXIT_CODE: i32 = 75;

/// Windows Credential Manager entry that holds the user's rig key.
const KEYRING_SERVICE: &str = "Plexar Harness";
const KEYRING_USER: &str = "default";

/// Default rig base URL, overridden by `PLEXAR_RIG_URL` (same default as the bundle's
/// `llm-pi-ai` provider config in `packages/bundle/plexar/cordis.patch.yml`).
const DEFAULT_RIG_URL: &str = "https://plexar-llm.boord-its.com";

fn rig_url() -> String {
    std::env::var("PLEXAR_RIG_URL").unwrap_or_else(|_| DEFAULT_RIG_URL.to_string())
}

fn keyring_entry() -> Result<keyring::Entry, keyring::Error> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
}

/// Reads the stored key, if any. A "no entry" result is `Ok(None)`; any other keyring failure
/// (locked store, platform error) is also treated as "no stored key" so startup degrades to the
/// env fallback or the sign-in card rather than failing outright.
fn stored_key() -> Option<String> {
    keyring_entry().ok()?.get_password().ok()
}

/// Resolves the key to use at startup: the keyring, else the `PLEXAR_HARNESS_KEY` developer
/// fallback. Returns which source it came from, since only a keyring-sourced key is left alone
/// on an explicit invalid decision ("delete nothing yet" — behavior step 4).
fn resolve_startup_key() -> Option<String> {
    stored_key().or_else(|| std::env::var("PLEXAR_HARNESS_KEY").ok())
}

/// What the loading page shows while the Host starts, or instead of the spinner when a key is
/// missing or was rejected.
#[derive(Clone, Default)]
struct Status {
    error: Option<String>,
    /// Set instead of `error` when the loading page must show the sign-in card. `None` message
    /// means "show the card with no message" (no key at all yet).
    needs_signin: Option<Option<String>>,
}

/// Tracks the current Host child by pid (not the `Child` handle itself, so the supervisor thread
/// can own the blocking `wait()` without holding a lock `stop_host` also needs).
struct HostState {
    child_pid: Arc<Mutex<Option<u32>>>,
    shutting_down: Arc<AtomicBool>,
    status: Arc<Mutex<Status>>,
}

fn harness_root() -> PathBuf {
    std::env::var_os("PLEXAR_HARNESS_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../../..")))
}

/// The loading page polls this until the window navigates away, an error appears, or the
/// sign-in card must be shown.
#[tauri::command]
fn host_status(state: tauri::State<HostState>) -> serde_json::Value {
    let status = state.status.lock().unwrap().clone();
    serde_json::json!({
        "error": status.error,
        "needsSignin": status.needs_signin.is_some(),
        "signinMessage": status.needs_signin.flatten(),
    })
}

/// Tauri command backing the sign-in card's Sign in button. Validates the key's shape, checks it
/// against `/api/me`, and on success stores it and starts the Host with it. Every other path
/// returns a message string for the card to display; it never starts the Host or touches the
/// keyring.
// `async`: the /api/me check can take up to its 10 s timeout, which must not block the window.
#[tauri::command(async)]
fn sign_in(app: tauri::AppHandle, state: tauri::State<HostState>, key: String) -> Result<(), String> {
    let trimmed = key.trim().to_string();
    if !auth::key_looks_valid(&trimmed) {
        return Err("That doesn't look like a Plexar key. Keys start with plx_.".to_string());
    }
    match auth::check(&rig_url(), &trimmed) {
        auth::CheckResult::Decision(auth::Decision::Valid) => {
            if let Ok(entry) = keyring_entry() {
                let _ = entry.set_password(&trimmed);
            }
            start_host(&app, &state, trimmed)
        }
        auth::CheckResult::Decision(auth::Decision::Invalid) => {
            Err("That key isn't valid, or it has been revoked.".to_string())
        }
        auth::CheckResult::Decision(auth::Decision::NoApiProduct) => {
            Err("Your account doesn't have API access yet. Ask the Plexar owner to enable API for you.".to_string())
        }
        auth::CheckResult::NetworkError => {
            Err("Can't reach Plexar. Check your connection and try again.".to_string())
        }
    }
}

/// Tauri command that signs the user out: deletes the stored key, stops the Host, and shows the
/// sign-in card. The UI has no entry point that calls this yet (out of scope for N54); it exists
/// so a future sign-out control has something to invoke.
#[tauri::command]
fn sign_out(state: tauri::State<HostState>) {
    if let Ok(entry) = keyring_entry() {
        let _ = entry.delete_credential();
    }
    stop_host(&state);
    *state.status.lock().unwrap() = Status { error: None, needs_signin: Some(None) };
}

/// Tauri command backing the sign-in card's "Get your key" link: opens the rig portal root (its
/// Access home screen) in the system browser.
#[tauri::command]
fn open_portal() -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("cmd")
            .args(["/C", "start", "", &rig_url()])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        Command::new("xdg-open").arg(rig_url()).status().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Spawn one `plexar-harness web` child with `key` as its `PLEXAR_HARNESS_KEY` (child env only —
/// the app's own process env is never touched). `PLEXAR_DESKTOP=1` tells the Host it runs under
/// the desktop app, so its `plexarUpdate.restart()` Remote method is available instead of
/// refused.
fn spawn_host_process(key: &str) -> Result<Child, String> {
    let cli = harness_root().join("packages/bundle/plexar/cli/plexar-harness.mjs");
    let mut command = Command::new("node");
    command
        .arg(&cli)
        .args(["web", "--no-open", "--port", "0"])
        .env("PLEXAR_DESKTOP", "1")
        .env("PLEXAR_HARNESS_KEY", key)
        .current_dir(std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_else(|| ".".into()))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .spawn()
        .map_err(|e| format!("could not start Node ({e}). Install Node 22.19+ and make sure `node` is on PATH."))
}

/// Run one Host child to completion: stream its stderr into `last_err`, navigate the main window
/// to its `dsh web: <url>` line, and report whether navigation happened before it exited.
fn run_host_once(app: &tauri::AppHandle, mut child: Child) -> (std::process::ExitStatus, bool, String) {
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let last_err = Arc::new(Mutex::new(String::new()));
    let navigated = Arc::new(Mutex::new(false));

    let err_sink = last_err.clone();
    let stderr_thread = thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if !line.trim().is_empty() {
                *err_sink.lock().unwrap() = line;
            }
        }
    });

    let handle = app.clone();
    let navigated_sink = navigated.clone();
    let stdout_thread = thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if *navigated_sink.lock().unwrap() {
                continue;
            }
            if let Some(url) = line.strip_prefix("dsh web: ") {
                if let (Some(window), Ok(url)) = (handle.get_webview_window("main"), Url::parse(url.trim())) {
                    let _ = window.navigate(url);
                    *navigated_sink.lock().unwrap() = true;
                }
            }
        }
    });

    let status = child.wait().expect("wait on Host child");
    let _ = stdout_thread.join();
    let _ = stderr_thread.join();
    let did_navigate = *navigated.lock().unwrap();
    let reason = last_err.lock().unwrap().clone();
    (status, did_navigate, reason)
}

/// Spawn the Host with `key` and keep it running: on exit code 75 (a `plexarUpdate.restart()`
/// request, pinned in the shared contract) respawn it with the same key and navigate the same
/// window to its new URL. Any other exit is today's behaviour — a startup failure shows the last
/// stderr line; an exit after navigation leaves the window as-is.
fn start_host(app: &tauri::AppHandle, state: &HostState, key: String) -> Result<(), String> {
    let first_child = spawn_host_process(&key)?;
    *state.child_pid.lock().unwrap() = Some(first_child.id());
    state.status.lock().unwrap().needs_signin = None;
    state.shutting_down.store(false, Ordering::SeqCst);

    let handle = app.clone();
    let status = state.status.clone();
    let shutting_down = state.shutting_down.clone();
    let child_pid = state.child_pid.clone();

    thread::spawn(move || {
        let mut child = first_child;
        loop {
            let (exit_status, navigated, last_err) = run_host_once(&handle, child);
            *child_pid.lock().unwrap() = None;

            if shutting_down.load(Ordering::SeqCst) {
                return;
            }

            if exit_status.code() == Some(RESTART_EXIT_CODE) {
                match spawn_host_process(&key) {
                    Ok(next) => {
                        *child_pid.lock().unwrap() = Some(next.id());
                        child = next;
                        continue;
                    }
                    Err(message) => {
                        status.lock().unwrap().error = Some(message);
                        return;
                    }
                }
            }

            // Any other exit code before navigation is a startup failure; after navigation the
            // Host simply stopped and today's loading-page error path does not apply.
            if !navigated {
                let message = last_err
                    .strip_prefix("plexar-harness: ")
                    .unwrap_or(if last_err.is_empty() { "the harness exited before it was ready" } else { &last_err })
                    .to_string();
                status.lock().unwrap().error = Some(message);
            }
            return;
        }
    });

    Ok(())
}

/// Stop the Host and everything it started (Node children, language servers, shells). Works for
/// the respawned child too: `state.child_pid` tracks whichever process is current.
fn stop_host(state: &HostState) {
    state.shutting_down.store(true, Ordering::SeqCst);
    if let Some(pid) = state.child_pid.lock().unwrap().take() {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .creation_flags(0x0800_0000)
                .status();
        }
        #[cfg(not(windows))]
        {
            let _ = Command::new("kill").arg(pid.to_string()).status();
        }
    }
}

/// Resolves the startup key (keyring, else env) and decides what to show: no key shows the
/// sign-in card with no message and does not start the Host; a valid key starts the Host; an
/// explicit invalid/no-product decision shows the card with that message (the stored key, if
/// any, is left in place — "delete nothing yet"); a network failure starts the Host anyway
/// (offline tolerance).
fn start_at_launch(app: &tauri::AppHandle, state: &HostState) {
    let Some(key) = resolve_startup_key() else {
        state.status.lock().unwrap().needs_signin = Some(None);
        return;
    };
    let outcome = match auth::check(&rig_url(), &key) {
        auth::CheckResult::Decision(auth::Decision::Valid) => Ok(key),
        auth::CheckResult::Decision(auth::Decision::Invalid) => {
            Err("That key isn't valid, or it has been revoked.".to_string())
        }
        auth::CheckResult::Decision(auth::Decision::NoApiProduct) => {
            Err("Your account doesn't have API access yet. Ask the Plexar owner to enable API for you.".to_string())
        }
        auth::CheckResult::NetworkError => Ok(key),
    };
    match outcome {
        Ok(key) => {
            if let Err(message) = start_host(app, state, key) {
                state.status.lock().unwrap().error = Some(message);
            }
        }
        Err(message) => {
            state.status.lock().unwrap().needs_signin = Some(Some(message));
        }
    }
}

fn main() {
    tauri::Builder::default()
        .manage(HostState {
            child_pid: Arc::new(Mutex::new(None)),
            shutting_down: Arc::new(AtomicBool::new(false)),
            status: Arc::new(Mutex::new(Status::default())),
        })
        .invoke_handler(tauri::generate_handler![host_status, sign_in, sign_out, open_portal])
        .setup(|app| {
            let handle = app.handle().clone();
            let state = app.state::<HostState>();
            start_at_launch(&handle, &state);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the Plexar Harness app")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_host(&app.state::<HostState>());
            }
        });
}
