mod auth_store;
mod tray;

use std::sync::Mutex;
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;

struct StartupDeepLink(Mutex<Option<String>>);

#[tauri::command]
fn notify_native(app: tauri::AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn take_startup_deep_link(state: State<'_, StartupDeepLink>) -> Option<String> {
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_link = std::env::args().find(|a| a.starts_with("chess12://"));

    tauri::Builder::default()
        .manage(StartupDeepLink(Mutex::new(initial_link)))
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
                for arg in args {
                    if arg.starts_with("chess12://") {
                        let _ = win.emit("chess12:deep-link", arg);
                    }
                }
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            tray::setup_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|win, event| {
            if win.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let _ = win.hide();
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            auth_store::get_refresh_token,
            auth_store::set_refresh_token,
            notify_native,
            take_startup_deep_link,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 12x12 Tactical Chess desktop application");
}
