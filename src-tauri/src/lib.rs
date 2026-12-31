mod db;
mod matcher;
mod mcp;
mod models;
mod server;
mod settings;

use crate::db::open_and_init_db;
use crate::models::RequestLog;
use crate::server::{build_http_client, build_router, AppState};
use crate::settings::read_settings;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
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

static WINDOW_COUNTER: AtomicUsize = AtomicUsize::new(1);

fn next_window_label(app: &AppHandle) -> String {
    if app.get_webview_window("main").is_none() {
        return "main".to_string();
    }
    loop {
        let idx = WINDOW_COUNTER.fetch_add(1, Ordering::SeqCst) + 1;
        let label = format!("window-{}", idx);
        if app.get_webview_window(&label).is_none() {
            return label;
        }
    }
}

fn create_main_window(app: &AppHandle, port: u16) -> tauri::Result<()> {
    let url = format!("http://localhost:{}", port)
        .parse()
        .expect("valid localhost URL");
    let label = next_window_label(app);

    WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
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

fn build_app_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let new_window_item = MenuItem::with_id(
        app,
        "new-window",
        "New MockShare Window",
        true,
        Some("CmdOrCtrl+N"),
    )?;
    let import_item = MenuItem::with_id(
        app,
        "import-file",
        "Import...",
        true,
        Some("CmdOrCtrl+I"),
    )?;
    let force_close_item = MenuItem::with_id(
        app,
        "force-close",
        "Force Close",
        true,
        Some("CmdOrCtrl+Shift+Q"),
    )?;

    #[cfg(target_os = "macos")]
    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &new_window_item,
            &import_item,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
            &force_close_item,
        ],
    )?;

    #[cfg(not(target_os = "macos"))]
    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &new_window_item,
            &import_item,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
            &force_close_item,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::with_items(
            app,
            "MockShare",
            true,
            &[
                &PredefinedMenuItem::about(app, None, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;
        Menu::with_items(app, &[&app_menu, &file_menu, &edit_menu, &window_menu])
    }

    #[cfg(not(target_os = "macos"))]
    {
        Menu::with_items(app, &[&file_menu, &edit_menu, &window_menu])
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let active_port = Arc::new(AtomicU16::new(4785));
    let port_for_menu = active_port.clone();
    let port_for_events = active_port.clone();

    let app = tauri::Builder::default()
        .menu(build_app_menu)
        .on_menu_event(move |app_handle, event| {
            if event.id() == "new-window" {
                let port = port_for_menu.load(Ordering::SeqCst);
                let _ = create_main_window(app_handle, port);
            } else if event.id() == "import-file" {
                let target_win = app_handle
                    .webview_windows()
                    .into_values()
                    .find(|w| w.is_focused().unwrap_or(false))
                    .or_else(|| app_handle.get_webview_window("main"))
                    .or_else(|| app_handle.webview_windows().into_values().next());
                if let Some(win) = target_win {
                    let _ = win.eval("window.dispatchEvent(new CustomEvent('mockshare:open-import'))");
                }
            } else if event.id() == "force-close" {
                std::process::exit(0);
            }
        })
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
                        } else if let Ok(url) = format!("http://localhost:{}", current_port).parse::<tauri::Url>() {
                            for (_, win) in app_handle.webview_windows() {
                                let _ = win.navigate(url.clone());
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
            if app_handle.webview_windows().is_empty() {
                let port = port_for_events.load(Ordering::SeqCst);
                let _ = create_main_window(app_handle, port);
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (&app_handle, &event, &port_for_events);
    });
}
