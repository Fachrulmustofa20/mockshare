mod db;
mod matcher;
mod models;
mod server;
mod settings;

use crate::db::open_and_init_db;
use crate::models::RequestLog;
use crate::server::{build_http_client, build_router, AppState};
use crate::settings::read_settings;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::{broadcast, mpsc, oneshot};

fn resolve_data_dir(app: &tauri::App) -> PathBuf {
    if let Ok(env_dir) = std::env::var("MOCKSHARE_DATA_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    let app_data = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("data"));

    // Preserve existing legacy data directory (`.../MockShare/data`) if present
    if let Some(parent) = app_data.parent() {
        let legacy_dir = parent.join("MockShare").join("data");
        if legacy_dir.join("mockshare.db").exists() {
            return legacy_dir;
        }
    }

    app_data.join("data")
}

fn find_available_port(preferred: u16) -> u16 {
    if let Ok(listener) = TcpListener::bind(("0.0.0.0", preferred)) {
        drop(listener);
        return preferred;
    }
    if let Ok(listener) = TcpListener::bind(("0.0.0.0", 0)) {
        if let Ok(addr) = listener.local_addr() {
            let port = addr.port();
            drop(listener);
            return port;
        }
    }
    4785
}

fn open_external_url(url: &str) {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
}

fn create_main_window(app: &AppHandle, port: u16) -> tauri::Result<()> {
    let url = format!("http://localhost:{}", port)
        .parse()
        .expect("valid localhost URL");

    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
        .title("MockShare")
        .inner_size(1320.0, 860.0)
        .min_inner_size(960.0, 640.0)
        .on_navigation(|target| {
            let host = target.host_str().unwrap_or_default();
            let is_local = host == "localhost" || host == "127.0.0.1";
            if !is_local && (target.scheme() == "http" || target.scheme() == "https") {
                open_external_url(target.as_str());
                return false;
            }
            true
        })
        .build()?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let active_port = Arc::new(AtomicU16::new(4785));
    let port_for_events = active_port.clone();

    let app = tauri::Builder::default()
        .setup(move |app| {
            let data_dir = resolve_data_dir(app);
            let conn = open_and_init_db(&data_dir)?;
            let initial_settings = read_settings(&data_dir, 4785);
            let initial_port = find_available_port(initial_settings.port);
            active_port.store(initial_port, Ordering::SeqCst);

            let (log_tx, _) = broadcast::channel::<RequestLog>(256);
            let (port_change_tx, mut port_change_rx) = mpsc::unbounded_channel::<u16>();

            let state = AppState {
                db: Arc::new(Mutex::new(conn)),
                data_dir,
                active_port: active_port.clone(),
                log_tx,
                http_client: build_http_client(),
                port_change_tx,
                memory_logs: Arc::new(Mutex::new(std::collections::HashMap::new())),
            };

            let app_handle = app.handle().clone();
            let server_port = active_port.clone();
            let (ready_tx, ready_rx) = std::sync::mpsc::channel::<u16>();

            std::thread::spawn(move || {
                let rt = tokio::runtime::Builder::new_multi_thread()
                    .enable_all()
                    .build()
                    .expect("failed to create tokio runtime");

                rt.block_on(async move {
                    let mut current_port = initial_port;
                    let mut notified_initial = false;

                    loop {
                        server_port.store(current_port, Ordering::SeqCst);
                        let listener = match tokio::net::TcpListener::bind(("0.0.0.0", current_port)).await {
                            Ok(l) => l,
                            Err(_) => {
                                let fallback = find_available_port(0);
                                current_port = fallback;
                                server_port.store(current_port, Ordering::SeqCst);
                                tokio::net::TcpListener::bind(("0.0.0.0", current_port))
                                    .await
                                    .expect("failed to bind fallback port")
                            }
                        };

                        if !notified_initial {
                            let _ = ready_tx.send(current_port);
                            notified_initial = true;
                        } else if let Some(win) = app_handle.get_webview_window("main") {
                            if let Ok(url) = format!("http://localhost:{}", current_port).parse() {
                                let _ = win.navigate(url);
                            }
                        }

                        let router = build_router(state.clone());
                        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

                        let server_handle = tokio::spawn(async move {
                            let _ = axum::serve(listener, router)
                                .with_graceful_shutdown(async {
                                    let _ = shutdown_rx.await;
                                })
                                .await;
                        });

                        match port_change_rx.recv().await {
                            Some(next_port) => {
                                let _ = shutdown_tx.send(());
                                let _ = server_handle.await;
                                current_port = next_port;
                            }
                            None => {
                                let _ = server_handle.await;
                                break;
                            }
                        }
                    }
                });
            });

            let bound_port = ready_rx.recv().unwrap_or(initial_port);
            create_main_window(app.handle(), bound_port)?;

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(move |app_handle, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } = event
        {
            if app_handle.get_webview_window("main").is_none() {
                let port = port_for_events.load(Ordering::SeqCst);
                let _ = create_main_window(app_handle, port);
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (&app_handle, &event, &port_for_events);
    });
}
