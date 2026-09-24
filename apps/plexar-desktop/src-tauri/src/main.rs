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
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use tauri::{Manager, RunEvent, Url};

/// Host exit code that means "restart me", per the pinned desktop-restart contract.
const RESTART_EXIT_CODE: i32 = 75;

/// What the loading page shows while the Host starts.
#[derive(Clone, Default)]
struct Status {
    error: Option<String>,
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

/// The loading page polls this until the window navigates away or an error appears.
#[tauri::command]
fn host_status(state: tauri::State<HostState>) -> serde_json::Value {
    let status = state.status.lock().unwrap().clone();
    serde_json::json!({ "error": status.error })
}

/// Spawn one `plexar-harness web` child. `PLEXAR_DESKTOP=1` tells the Host it runs under the
/// desktop app, so its `plexarUpdate.restart()` Remote method is available instead of refused.
fn spawn_host_process() -> Result<Child, String> {
    let cli = harness_root().join("packages/bundle/plexar/cli/plexar-harness.mjs");
    let mut command = Command::new("node");
    command
        .arg(&cli)
        .args(["web", "--no-open", "--port", "0"])
        .env("PLEXAR_DESKTOP", "1")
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

/// Spawn the Host and keep it running: on exit code 75 (a `plexarUpdate.restart()` request,
/// pinned in the shared contract) respawn it and navigate the same window to its new URL. Any
/// other exit is today's behaviour — a startup failure shows the last stderr line; an exit after
/// navigation leaves the window as-is.
fn start_host(app: &tauri::AppHandle, state: &HostState) -> Result<(), String> {
    let first_child = spawn_host_process()?;
    *state.child_pid.lock().unwrap() = Some(first_child.id());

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
                match spawn_host_process() {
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

fn main() {
    tauri::Builder::default()
        .manage(HostState {
            child_pid: Arc::new(Mutex::new(None)),
            shutting_down: Arc::new(AtomicBool::new(false)),
            status: Arc::new(Mutex::new(Status::default())),
        })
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
