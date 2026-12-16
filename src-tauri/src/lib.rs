mod token;
mod tray;

use tauri::{AppHandle, Runtime};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// CmdOrCtrl+Shift+M brings the main window forward from anywhere.
fn open_shortcut() -> Shortcut {
    #[cfg(target_os = "macos")]
    let cmd_or_ctrl = Modifiers::SUPER;
    #[cfg(not(target_os = "macos"))]
    let cmd_or_ctrl = Modifiers::CONTROL;
    Shortcut::new(Some(cmd_or_ctrl | Modifiers::SHIFT), Code::KeyM)
}

/// A taken shortcut is not fatal: Dayline still opens from the menu bar and the Dock.
fn register_shortcut<R: Runtime>(app: &AppHandle<R>) {
    if let Err(e) = app.global_shortcut().register(open_shortcut()) {
        eprintln!("Dayline: could not register Cmd+Shift+M: {e}");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed && *shortcut == open_shortcut() {
                        let _ = tray::bring_main(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            tray::setup(app.handle())?;
            register_shortcut(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            token::token_get,
            token::token_exists,
            token::token_save,
            token::token_delete,
            token::token_from_gh_cli,
            tray::tray_set_attention,
            tray::show_main,
            tray::open_settings,
            tray::app_quit
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app, _event| {
        // Clicking the Dock icon brings back the hidden main window.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            let _ = tray::bring_main(_app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shortcut_is_cmd_shift_m() {
        let expected: Shortcut = "CmdOrCtrl+Shift+M".parse().unwrap();
        assert_eq!(open_shortcut(), expected);
    }
}
