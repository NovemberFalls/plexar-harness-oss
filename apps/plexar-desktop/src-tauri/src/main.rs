//! Plexar Harness desktop app.
//!
//! Shows a local loading page, starts `plexar-harness web --no-open --port 0` as a child process,
//! reads the `dsh web: <url>` line it prints, and navigates the window to that URL (the one-time
//! token in it signs the webview in). When the Host exits before printing a URL, the loading page
//! shows its last stderr line. Closing the app stops the Host and its child processes.
//!
//! The harness checkout is `PLEXAR_HARNESS_ROOT`, else the checkout this app was built from. Node
//! comes from PATH. `PLEXAR_HARNESS_KEY` and the other rig variables pass through.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;

use tauri::{Manager, RunEvent, Url};

/// What the loading page shows while the Host starts.
#[derive(Clone, Default)]
struct Status {
    error: Option<String>,
}

struct HostState {
    child: Mutex<Option<Child>>,
    status: Arc<Mutex<Status>>,
}

fn harness_root() -> PathBuf {
    std::env::var_os("PLEXAR_HARNESS_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../../..")))
}

/// The loading page polls this until the window navigates away or an error appears.
#[tauri::command]
fn host_status(state: tauri::State<HostState>) -> serde_json::Value {
    let status = state.status.lock().unwrap().clone();
    serde_json::json!({ "error": status.error })
}

fn start_host(app: &tauri::AppHandle, state: &HostState) -> Result<(), String> {
    let cli = harness_root().join("packages/bundle/plexar/cli/plexar-harness.mjs");
    let mut command = Command::new("node");
    command
        .arg(&cli)
        .args(["web", "--no-open", "--port", "0"])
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
    let mut child = command
        .spawn()
        .map_err(|e| format!("could not start Node ({e}). Install Node 22.19+ and make sure `node` is on PATH."))?;

    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let last_err = Arc::new(Mutex::new(String::new()));

    let err_sink = last_err.clone();
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if !line.trim().is_empty() {
                *err_sink.lock().unwrap() = line;
            }
        }
    });

    let handle = app.clone();
    let status = state.status.clone();
    thread::spawn(move || {
        let mut navigated = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if navigated {
                continue;
            }
            if let Some(url) = line.strip_prefix("dsh web: ") {
                if let (Some(window), Ok(url)) = (handle.get_webview_window("main"), Url::parse(url.trim())) {
                    let _ = window.navigate(url);
                    navigated = true;
                }
            }
        }
        // stdout closed: the Host exited. Before navigation that is a startup failure.
        if !navigated {
            let reason = last_err.lock().unwrap().clone();
            let message = reason
                .strip_prefix("plexar-harness: ")
                .unwrap_or(if reason.is_empty() { "the harness exited before it was ready" } else { &reason })
                .to_string();
            status.lock().unwrap().error = Some(message);
        }
    });

    *state.child.lock().unwrap() = Some(child);
    Ok(())
}

/// Stop the Host and everything it started (Node children, language servers, shells).
fn stop_host(state: &HostState) {
    if let Some(mut child) = state.child.lock().unwrap().take() {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("taskkill")
                .args(["/PID", &child.id().to_string(), "/T", "/F"])
                .creation_flags(0x0800_0000)
                .status();
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn main() {
    tauri::Builder::default()
        .manage(HostState { child: Mutex::new(None), status: Arc::new(Mutex::new(Status::default())) })
        .invoke_handler(tauri::generate_handler![host_status])
        .setup(|app| {
            let handle = app.handle().clone();
            let state = app.state::<HostState>();
            if let Err(message) = start_host(&handle, &state) {
                state.status.lock().unwrap().error = Some(message);
            }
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
