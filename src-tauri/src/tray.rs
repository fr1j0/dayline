//! The menu-bar icon and the dropdown it opens, Dayline's only window.
//!
//! Placement works in points (macOS global coordinates, top-left origin). Tauri reports the tray
//! icon in pixels of the display that holds it, so the display is found first, then the dropdown
//! is placed in that display's work area.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Runtime, WebviewWindow, WindowEvent};

const TRAY_ID: &str = "dayline";
pub const DROPDOWN: &str = "dropdown";
/// Sent to the dropdown each time it is shown; the page picks a new hello on it.
pub const DROPDOWN_SHOWN: &str = "dropdown-shown";
/// Space between the menu bar and the top of the dropdown, in points.
const GAP: f64 = 6.0;
/// Space kept clear between the dropdown and the sides and bottom of the work area, in points.
const MARGIN: f64 = 8.0;
/// The collapsed size before the page has measured itself, in points.
const COLLAPSED: (f64, f64) = (560.0, 470.0);
/// A tray click this soon after the dropdown hid on blur is the same click that blurred it.
const REOPEN_GUARD: Duration = Duration::from_millis(300);

const ICON: Image<'static> = tauri::include_image!("icons/tray.png");
const ICON_ATTENTION: Image<'static> = tauri::include_image!("icons/tray-attention.png");

/// A rectangle, in points unless said otherwise.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Area {
    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.x + self.width && y >= self.y && y < self.y + self.height
    }
}

/// One display: its whole frame and its work area (without the menu bar and the Dock), in points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Display {
    pub bounds: Area,
    pub work: Area,
    pub scale: f64,
}

/// The dropdown's window state, shared by the tray, the shortcut and the page's commands.
pub struct Dropdown {
    /// When the dropdown last hid because it lost focus.
    hidden_at: Mutex<Option<Instant>>,
    /// The tray icon, in pixels as Tauri reports it, from the last click or lookup.
    tray: Mutex<Option<Area>>,
    /// The size the page last asked for, in points.
    size: Mutex<(f64, f64)>,
    /// Pinned: stays open when it loses focus.
    pinned: AtomicBool,
}

impl Default for Dropdown {
    fn default() -> Self {
        Self {
            hidden_at: Mutex::new(None),
            tray: Mutex::new(None),
            size: Mutex::new(COLLAPSED),
            pinned: AtomicBool::new(false),
        }
    }
}

/// Whether a press on the tray icon should show the hidden dropdown: not when the press
/// itself just closed it (the press blurs the dropdown before its event arrives).
pub fn should_show(hidden_ago: Option<Duration>) -> bool {
    hidden_ago.is_none_or(|ago| ago > REOPEN_GUARD)
}

/// Menu-bar heights a status item can have, in points: 22 to 24 on most Macs, about 37 next to a notch.
const MENU_BAR: (f64, f64) = (22.0, 38.0);

/// How far `value` is outside `[low, high]`.
fn outside(value: f64, (low, high): (f64, f64)) -> f64 {
    (low - value).max(value - high).max(0.0)
}

/// The display holding the tray icon, and the icon in that display's points.
///
/// `tray` is in pixels: points times the scale of the display that holds it, which is not known yet.
/// Each display whose frame holds the icon's centre, read at that display's scale, is a candidate.
/// Read at the wrong scale the icon is half or twice its real height, so candidates are ranked by
/// how far the icon's height is from a menu bar's (that display's own menu-bar height when it shows
/// one, else the usual range, since a menu bar that hides itself leaves no strip), then by how far
/// the icon is from the display's top edge. One display is returned, the best.
pub fn tray_display(tray: Area, displays: &[Display]) -> Option<(Display, Area)> {
    displays
        .iter()
        .map(|d| {
            let s = d.scale;
            (*d, Area { x: tray.x / s, y: tray.y / s, width: tray.width / s, height: tray.height / s })
        })
        .filter(|(d, icon)| d.bounds.contains(icon.x + icon.width / 2.0, icon.y + icon.height / 2.0))
        .map(|(d, icon)| {
            let bar = d.work.y - d.bounds.y;
            let range = if bar > 1.0 { (bar.min(MENU_BAR.0), bar.max(MENU_BAR.1)) } else { MENU_BAR };
            let miss = outside(icon.height, range) + (icon.y - d.bounds.y).abs();
            (miss, d, icon)
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, d, icon)| (d, icon))
}

/// The dropdown's top edge: just below the tray icon.
pub fn dropdown_top(tray: Area) -> f64 {
    tray.y + tray.height + GAP
}

/// Where the dropdown goes: its top edge under the icon, centred on it, kept inside the work
/// area, and shrunk to fit when the asked size is wider or taller than the room there.
pub fn place(tray: Area, width: f64, height: f64, work: Area) -> Area {
    let top = dropdown_top(tray).max(work.y);
    let width = width.min(work.width - 2.0 * MARGIN).max(0.0);
    let height = height.min(work.y + work.height - MARGIN - top).max(0.0);
    let left = work.x + MARGIN;
    let right = (work.x + work.width - MARGIN - width).max(left);
    let x = (tray.x + tray.width / 2.0 - width / 2.0).clamp(left, right);
    Area { x, y: top, width, height }
}

fn icon(attention: bool) -> Image<'static> {
    if attention { ICON_ATTENTION } else { ICON }
}

fn pixels(rect: Rect) -> Area {
    let at = rect.position.to_physical::<f64>(1.0);
    let size = rect.size.to_physical::<f64>(1.0);
    Area { x: at.x, y: at.y, width: size.width, height: size.height }
}

fn displays<R: Runtime>(app: &AppHandle<R>) -> Vec<Display> {
    let points = |x: i32, y: i32, w: u32, h: u32, s: f64| Area {
        x: x as f64 / s,
        y: y as f64 / s,
        width: w as f64 / s,
        height: h as f64 / s,
    };
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let s = m.scale_factor();
            let (at, size, work) = (m.position(), m.size(), m.work_area());
            Display {
                bounds: points(at.x, at.y, size.width, size.height, s),
                work: points(work.position.x, work.position.y, work.size.width, work.size.height, s),
                scale: s,
            }
        })
        .collect()
}

/// Remembers where the tray icon is: the clicked rect, else the icon's current rect.
fn remember_tray<R: Runtime>(app: &AppHandle<R>, clicked: Option<Rect>) {
    let rect = clicked.or_else(|| app.tray_by_id(TRAY_ID).and_then(|t| t.rect().ok().flatten()));
    if let (Some(rect), Ok(mut tray)) = (rect, app.state::<Dropdown>().tray.lock()) {
        *tray = Some(pixels(rect));
    }
}

/// Sizes the dropdown and anchors it under the tray icon. Without a known icon, it only resizes.
/// Tauri has no animated resize, so the change snaps.
fn place_window<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>) {
    let state = app.state::<Dropdown>();
    let (width, height) = state.size.lock().map(|s| *s).unwrap_or(COLLAPSED);
    let tray = state.tray.lock().ok().and_then(|t| *t);
    let at = tray.and_then(|t| tray_display(t, &displays(app))).map(|(d, icon)| place(icon, width, height, d.work));
    match at {
        Some(a) => {
            let _ = window.set_size(LogicalSize::new(a.width, a.height));
            let _ = window.set_position(LogicalPosition::new(a.x, a.y));
        }
        None => {
            let _ = window.set_size(LogicalSize::new(width, height));
        }
    }
}

/// Shows the dropdown. Only a show of a hidden dropdown is announced: reopening the app or the
/// sign-in show can reach an already open dropdown, and that must not replay the open motion.
fn show_dropdown<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>) {
    let was_visible = window.is_visible().unwrap_or(false);
    place_window(app, window);
    let _ = window.show();
    let _ = window.set_focus();
    if !was_visible {
        announce_shown(app);
    }
}

/// Tells the dropdown's page it has just been shown. Every show goes through `show_dropdown`
/// (tray click, the shortcut, reopening the app, sign-in), so each real show sends this once.
fn announce_shown<R: Runtime>(app: &AppHandle<R>) {
    let _ = app.emit_to(DROPDOWN, DROPDOWN_SHOWN, ());
}

/// Opens the dropdown (never closes it): for launching Dayline again from Finder or Spotlight,
/// which is the way in when macOS hides the menu-bar icon (behind the notch, or switched off
/// under System Settings > Menu Bar).
pub fn open<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(DROPDOWN) else { return };
    remember_tray(app, None);
    show_dropdown(app, &window);
}

/// Opens or closes the dropdown. `clicked` is the tray icon's rect on a click, `None` from the shortcut.
pub fn toggle<R: Runtime>(app: &AppHandle<R>, clicked: Option<Rect>) {
    let Some(window) = app.get_webview_window(DROPDOWN) else { return };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    if clicked.is_some() {
        let hidden_ago = app.state::<Dropdown>().hidden_at.lock().ok().and_then(|t| t.map(|at| at.elapsed()));
        if !should_show(hidden_ago) {
            return;
        }
    }
    remember_tray(app, clicked);
    show_dropdown(app, &window);
}

/// Builds the tray icon and sets up the dropdown: vibrancy, and hide on blur unless pinned.
pub fn setup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    app.manage(Dropdown::default());

    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(icon(false))
        .tooltip("Dayline")
        .on_tray_icon_event(|tray, event| {
            // The dropdown toggles on press, as macOS status menus do; the blur guard is timed from the press too.
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Down, rect, .. } = event {
                toggle(tray.app_handle(), Some(rect));
            }
        })
        .build(app)?;

    if let Some(window) = app.get_webview_window(DROPDOWN) {
        #[cfg(target_os = "macos")]
        {
            use window_vibrancy::{NSVisualEffectMaterial, apply_vibrancy};
            if let Err(_e) = apply_vibrancy(&window, NSVisualEffectMaterial::Popover, None, Some(16.0)) {
                #[cfg(debug_assertions)]
                eprintln!("Dayline: could not apply the dropdown's vibrancy: {_e}");
            }
        }
        let handle = app.clone();
        let target = window.clone();
        window.on_window_event(move |event| {
            if let WindowEvent::Focused(false) = event {
                let state = handle.state::<Dropdown>();
                if state.pinned.load(Ordering::Relaxed) {
                    return;
                }
                if let Ok(mut at) = state.hidden_at.lock() {
                    *at = Some(Instant::now());
                }
                let _ = target.hide();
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

/// The page asks for a size in points: its measured height when collapsed, the full app when expanded.
#[tauri::command]
pub fn dropdown_set_size<R: Runtime>(app: AppHandle<R>, width: f64, height: f64) -> Result<(), String> {
    if !(width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0) {
        return Err("The dropdown size is not valid".to_string());
    }
    if let Ok(mut size) = app.state::<Dropdown>().size.lock() {
        *size = (width, height);
    }
    let window = app.get_webview_window(DROPDOWN).ok_or("The dropdown is missing")?;
    place_window(&app, &window);
    Ok(())
}

/// Pinned, the dropdown stays open when it loses focus. Esc still closes it.
#[tauri::command]
pub fn dropdown_set_pinned<R: Runtime>(app: AppHandle<R>, pinned: bool) {
    app.state::<Dropdown>().pinned.store(pinned, Ordering::Relaxed);
}

/// Opens the dropdown without a click: only for sign-in, when there is no token at launch.
#[tauri::command]
pub fn dropdown_show<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let window = app.get_webview_window(DROPDOWN).ok_or("The dropdown is missing")?;
    remember_tray(&app, None);
    show_dropdown(&app, &window);
    Ok(())
}

#[tauri::command]
pub fn app_quit<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn showing_tells_the_dropdown_and_only_the_dropdown() {
        use std::sync::atomic::AtomicUsize;
        use std::sync::Arc;
        use tauri::Listener;

        let app = tauri::test::mock_app();
        let dropdown = tauri::WebviewWindowBuilder::new(&app, DROPDOWN, Default::default()).build().unwrap();
        let other = tauri::WebviewWindowBuilder::new(&app, "other", Default::default()).build().unwrap();
        let heard = Arc::new(AtomicUsize::new(0));
        let elsewhere = Arc::new(AtomicUsize::new(0));
        let h = heard.clone();
        dropdown.listen(DROPDOWN_SHOWN, move |_| { h.fetch_add(1, Ordering::SeqCst); });
        let e = elsewhere.clone();
        other.listen(DROPDOWN_SHOWN, move |_| { e.fetch_add(1, Ordering::SeqCst); });

        announce_shown(app.handle());
        announce_shown(app.handle());
        assert_eq!(heard.load(Ordering::SeqCst), 2);
        assert_eq!(elsewhere.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn showing_an_already_visible_dropdown_announces_nothing() {
        use std::sync::atomic::AtomicUsize;
        use std::sync::Arc;
        use tauri::Listener;

        let app = tauri::test::mock_app();
        app.manage(Dropdown::default());
        let dropdown = tauri::WebviewWindowBuilder::new(&app, DROPDOWN, Default::default()).build().unwrap();
        // The mock runtime reports every window as visible, which is the case under test.
        assert!(dropdown.is_visible().unwrap());
        let heard = Arc::new(AtomicUsize::new(0));
        let h = heard.clone();
        dropdown.listen(DROPDOWN_SHOWN, move |_| { h.fetch_add(1, Ordering::SeqCst); });

        show_dropdown(app.handle(), &dropdown);
        assert_eq!(heard.load(Ordering::SeqCst), 0);
    }

    fn area(x: f64, y: f64, width: f64, height: f64) -> Area {
        Area { x, y, width, height }
    }

    /// A 1512x982 point laptop at 2x with a 24 point menu bar.
    fn laptop() -> Display {
        Display { bounds: area(0.0, 0.0, 1512.0, 982.0), work: area(0.0, 24.0, 1512.0, 958.0), scale: 2.0 }
    }
    /// A 2560x1440 monitor at 1x to the laptop's right.
    fn monitor() -> Display {
        Display { bounds: area(1512.0, 0.0, 2560.0, 1440.0), work: area(1512.0, 25.0, 2560.0, 1415.0), scale: 1.0 }
    }

    #[test]
    fn a_press_shows_the_hidden_dropdown() {
        assert!(should_show(None));
        assert!(should_show(Some(Duration::from_secs(2))));
    }

    #[test]
    fn the_press_that_blurred_the_dropdown_does_not_reopen_it() {
        assert!(!should_show(Some(Duration::from_millis(80))));
    }

    #[test]
    fn the_dropdown_sits_just_below_the_menu_bar() {
        assert_eq!(dropdown_top(area(1200.0, 0.0, 30.0, 24.0)), 30.0);
    }

    #[test]
    fn collapsed_it_is_centred_under_the_icon() {
        let at = place(area(1000.0, 0.0, 30.0, 24.0), 560.0, 470.0, laptop().work);
        assert_eq!(at, area(735.0, 30.0, 560.0, 470.0));
    }

    #[test]
    fn expanded_it_keeps_its_top_edge_and_stays_inside_the_work_area() {
        let icon = area(1400.0, 0.0, 30.0, 24.0);
        let collapsed = place(icon, 560.0, 470.0, laptop().work);
        let expanded = place(icon, 1100.0, 720.0, laptop().work);
        assert_eq!(expanded.y, collapsed.y);
        assert_eq!(expanded, area(1512.0 - 8.0 - 1100.0, 30.0, 1100.0, 720.0));
    }

    #[test]
    fn near_the_left_edge_it_is_clamped_to_the_work_area() {
        let at = place(area(20.0, 0.0, 30.0, 24.0), 1100.0, 720.0, laptop().work);
        assert_eq!(at.x, 8.0);
    }

    #[test]
    fn wider_or_taller_than_the_work_area_it_shrinks_to_fit() {
        let small = area(0.0, 24.0, 1024.0, 616.0);
        let at = place(area(900.0, 0.0, 30.0, 24.0), 1100.0, 720.0, small);
        assert_eq!(at, area(8.0, 30.0, 1008.0, 640.0 - 8.0 - 30.0));
    }

    #[test]
    fn it_opens_on_the_display_that_holds_the_icon() {
        // The icon on the 1x monitor, in its pixels.
        let (d, icon) = tray_display(area(3800.0, 0.0, 30.0, 25.0), &[laptop(), monitor()]).unwrap();
        assert_eq!(d, monitor());
        assert_eq!(icon, area(3800.0, 0.0, 30.0, 25.0));
        let at = place(icon, 1100.0, 720.0, d.work);
        assert_eq!(at, area(4072.0 - 8.0 - 1100.0, 31.0, 1100.0, 720.0));
    }

    #[test]
    fn the_icon_on_a_2x_laptop_is_converted_to_points() {
        let (d, icon) = tray_display(area(2400.0, 0.0, 60.0, 48.0), &[monitor(), laptop()]).unwrap();
        assert_eq!(d, laptop());
        assert_eq!(icon, area(1200.0, 0.0, 30.0, 24.0));
    }

    #[test]
    fn with_the_menu_bar_on_a_secondary_display_above_the_main_one() {
        // The main display is at the origin; the one holding the menu bar sits above it, at negative y.
        let above = Display { bounds: area(0.0, -1080.0, 1920.0, 1080.0), work: area(0.0, -1055.0, 1920.0, 1055.0), scale: 1.0 };
        let (d, icon) = tray_display(area(1700.0, -1080.0, 30.0, 25.0), &[laptop(), above]).unwrap();
        assert_eq!(d, above);
        assert_eq!(place(icon, 560.0, 470.0, d.work), area(1920.0 - 8.0 - 560.0, -1049.0, 560.0, 470.0));
    }

    #[test]
    fn with_a_menu_bar_that_hides_itself_the_display_holding_the_icon_is_used() {
        let hiding = Display { work: laptop().bounds, ..laptop() };
        let (d, icon) = tray_display(area(2400.0, 0.0, 60.0, 48.0), &[hiding]).unwrap();
        assert_eq!((d, icon), (hiding, area(1200.0, 0.0, 30.0, 24.0)));
    }

    #[test]
    fn a_1x_icon_beside_a_2x_laptop_listed_first_picks_the_monitor() {
        // Read at 2x, the icon lands on the laptop's menu bar too, but at half a menu bar's height.
        let narrow = Display { bounds: area(1512.0, 0.0, 1680.0, 1050.0), work: area(1512.0, 25.0, 1680.0, 1025.0), scale: 1.0 };
        let (d, icon) = tray_display(area(2900.0, 0.0, 30.0, 25.0), &[laptop(), narrow]).unwrap();
        assert_eq!((d, icon), (narrow, area(2900.0, 0.0, 30.0, 25.0)));
    }

    #[test]
    fn with_menu_bars_that_hide_themselves_on_two_displays_the_scale_still_decides() {
        let hiding_laptop = Display { work: laptop().bounds, ..laptop() };
        let hiding_monitor = Display { bounds: area(1512.0, 0.0, 1680.0, 1050.0), work: area(1512.0, 0.0, 1680.0, 1050.0), scale: 1.0 };
        let both = [hiding_laptop, hiding_monitor];
        assert_eq!(tray_display(area(2900.0, 0.0, 30.0, 25.0), &both).unwrap().0, hiding_monitor);
        assert_eq!(tray_display(area(2400.0, 0.0, 60.0, 48.0), &both).unwrap().0, hiding_laptop);
    }

    #[test]
    fn an_icon_on_no_known_display_gives_no_place() {
        assert!(tray_display(area(-5000.0, 0.0, 30.0, 24.0), &[laptop()]).is_none());
    }

    #[test]
    fn the_tray_icons_are_22_points_at_2x() {
        for img in [icon(false), icon(true)] {
            assert_eq!((img.width(), img.height()), (44, 44));
        }
        assert_ne!(icon(false).rgba(), icon(true).rgba());
    }
}
