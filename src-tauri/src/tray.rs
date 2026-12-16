//! The menu-bar icon and the "Your day" panel it opens.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, PhysicalPosition, Rect, Runtime, WebviewWindow, WindowEvent};
use tauri_plugin_positioner::{Position, WindowExt};

const TRAY_ID: &str = "dayline";
pub const PANEL: &str = "panel";
pub const MAIN: &str = "main";
/// Space between the menu bar and the top of the panel, in points.
const GAP: f64 = 6.0;
/// A tray click this soon after the panel hid on blur is the same click that blurred it.
const REOPEN_GUARD: Duration = Duration::from_millis(300);

const ICON: Image<'static> = tauri::include_image!("icons/tray.png");
const ICON_ATTENTION: Image<'static> = tauri::include_image!("icons/tray-attention.png");

/// When the panel last hid because it lost focus.
#[derive(Default)]
pub struct PanelState(Mutex<Option<Instant>>);

/// Whether a tray click should show the panel: not while it is open, and not when
/// the click itself just closed it (the click blurs the panel before it arrives).
pub fn should_show(visible: bool, hidden_ago: Option<Duration>) -> bool {
    !visible && hidden_ago.is_none_or(|ago| ago > REOPEN_GUARD)
}

/// The panel's top edge in physical pixels: just below the tray icon.
pub fn panel_top(tray_y: f64, tray_height: f64, scale: f64) -> f64 {
    tray_y + tray_height + GAP * scale
}

fn icon(attention: bool) -> Image<'static> {
    if attention { ICON_ATTENTION } else { ICON }
}

fn toggle_panel<R: Runtime>(app: &AppHandle<R>, tray_rect: Rect) {
    let Some(panel) = app.get_webview_window(PANEL) else { return };
    let visible = panel.is_visible().unwrap_or(false);
    let hidden_ago = app.state::<PanelState>().0.lock().ok().and_then(|t| t.map(|at| at.elapsed()));
    if visible {
        let _ = panel.hide();
        return;
    }
    if !should_show(visible, hidden_ago) {
        return;
    }
    if panel.move_window(Position::TrayCenter).is_ok() {
        let scale = panel.scale_factor().unwrap_or(1.0);
        let tray_y = tray_rect.position.to_physical::<f64>(scale).y;
        let tray_h = tray_rect.size.to_physical::<f64>(scale).height;
        if let Ok(at) = panel.outer_position() {
            let _ = panel.set_position(PhysicalPosition::new(at.x as f64, panel_top(tray_y, tray_h, scale)));
        }
    }
    let _ = panel.show();
    let _ = panel.set_focus();
}

/// Builds the tray icon and sets up the panel window: vibrancy, and hide on blur.
pub fn setup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    app.manage(PanelState::default());

    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(icon(false))
        .tooltip("Dayline")
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle();
            tauri_plugin_positioner::on_tray_event(app, &event);
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = event {
                toggle_panel(app, rect);
            }
        })
        .build(app)?;

    if let Some(panel) = app.get_webview_window(PANEL) {
        #[cfg(target_os = "macos")]
        {
            use window_vibrancy::{NSVisualEffectMaterial, apply_vibrancy};
            let _ = apply_vibrancy(&panel, NSVisualEffectMaterial::Popover, None, Some(16.0));
        }
        let handle = app.clone();
        let window: WebviewWindow<R> = panel.clone();
        panel.on_window_event(move |event| {
            if let WindowEvent::Focused(false) = event {
                if let Ok(mut at) = handle.state::<PanelState>().0.lock() {
                    *at = Some(Instant::now());
                }
                let _ = window.hide();
            }
        });
    }

    // Closing the main window hides it, so the panel's "Open Dayline" can bring it back.
    // Quit (the panel or Cmd+Q) still ends the app.
    if let Some(main) = app.get_webview_window(MAIN) {
        let window = main.clone();
        main.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        });
    }
    Ok(())
}

/// Shows the dot on the menu-bar icon while something needs the user.
#[tauri::command]
pub fn tray_set_attention<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<(), String> {
    let tray = app.tray_by_id(TRAY_ID).ok_or("The menu-bar icon is missing")?;
    tray.set_icon_templated(Some(icon(on))).map_err(|e| e.to_string())
}

/// Brings the main window forward and closes the panel.
#[tauri::command]
pub fn show_main<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if let Some(panel) = app.get_webview_window(PANEL) {
        let _ = panel.hide();
    }
    let main = app.get_webview_window(MAIN).ok_or("The main window is missing")?;
    main.show().map_err(|e| e.to_string())?;
    main.unminimize().map_err(|e| e.to_string())?;
    main.set_focus().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn app_quit<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_click_shows_the_hidden_panel() {
        assert!(should_show(false, None));
        assert!(should_show(false, Some(Duration::from_secs(2))));
    }

    #[test]
    fn the_click_that_blurred_the_panel_does_not_reopen_it() {
        assert!(!should_show(false, Some(Duration::from_millis(80))));
    }

    #[test]
    fn an_open_panel_is_not_shown_again() {
        assert!(!should_show(true, None));
    }

    #[test]
    fn the_panel_sits_just_below_the_menu_bar() {
        assert_eq!(panel_top(0.0, 48.0, 2.0), 60.0);
        assert_eq!(panel_top(0.0, 24.0, 1.0), 30.0);
    }

    #[test]
    fn the_tray_icons_are_22_points_at_2x() {
        for img in [icon(false), icon(true)] {
            assert_eq!((img.width(), img.height()), (44, 44));
        }
        assert_ne!(icon(false).rgba(), icon(true).rgba());
    }
}
