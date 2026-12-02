mod auth_store;
mod tray;

use tauri::{Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

#[tauri::command]
fn notify_native(app: tauri::AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
        .invoke_handler(tauri::generate_handler![
            auth_store::get_refresh_token,
            auth_store::set_refresh_token,
            notify_native,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 12x12 Tactical Chess desktop application");
}
