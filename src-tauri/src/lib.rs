mod token;
mod tray;

use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// CmdOrCtrl+Shift+M opens or closes the dropdown from anywhere.
fn open_shortcut() -> Shortcut {
    #[cfg(target_os = "macos")]
    let cmd_or_ctrl = Modifiers::SUPER;
    #[cfg(not(target_os = "macos"))]
    let cmd_or_ctrl = Modifiers::CONTROL;
    Shortcut::new(Some(cmd_or_ctrl | Modifiers::SHIFT), Code::KeyM)
}

/// A taken shortcut is not fatal: Dayline still opens from the menu bar.
fn register_shortcut<R: Runtime>(app: &AppHandle<R>) {
    if let Err(e) = app.global_shortcut().register(open_shortcut()) {
        eprintln!("Dayline: could not register Cmd+Shift+M: {e}");
    }
}

/// Opening at login writes ~/Library/LaunchAgents/Dayline.plist, the file the Homebrew cask's zap removes.
fn login_item<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_autostart::Builder::new().app_name("Dayline").build()
}

/// A slim app menu. It is never shown (Dayline has no menu bar of its own), but its key equivalents
/// work while the dropdown has focus: Edit keeps Cmd+V into the token field, and Quit is Cmd+Q.
/// Leaving out the default Window and app items keeps Cmd+M and Cmd+H from minimising or hiding the
/// only window.
fn app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let dayline = Submenu::with_items(app, "Dayline", true, &[&PredefinedMenuItem::quit(app, Some("Quit Dayline"))?])?;
    let edit = Submenu::with_items(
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
    Menu::with_items(app, &[&dayline, &edit])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut app = tauri::Builder::default()
        .menu(app_menu)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        // Opening at login: a launch agent of the user's own, which needs no permission. Off until Settings turns it on.
        .plugin(login_item())
        // New versions: fetched and signature-checked in Rust; the page asks through the updater permissions.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed && *shortcut == open_shortcut() {
                        tray::toggle(app, None);
                    }
                })
                .build(),
        )
        .setup(|app| {
            tray::setup(app.handle())?;
            register_shortcut(app.handle());
            tray::start_beat(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            token::token_get,
            token::token_exists,
            token::token_save,
            token::token_delete,
            token::token_from_gh_cli,
            tray::tray_set_attention,
            tray::dropdown_set_size,
            tray::dropdown_resized,
            tray::dropdown_set_pinned,
            tray::dropdown_show,
            tray::app_quit,
            tray::app_restart
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    // Menu bar only: no Dock icon, no menu bar, no Cmd+Tab entry. Set before the event loop starts;
    // LSUIElement in Info.plist keeps the Dock icon from flashing at launch.
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    app.run(|app, event| {
        // Opening Dayline while it runs (Finder, Spotlight, `open`) shows the dropdown.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            tray::open(app);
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
