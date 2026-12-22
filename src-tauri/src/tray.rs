//! The menu-bar icon and the dropdown it opens, Dayline's only window.
//!
//! Placement works in points (macOS global coordinates, top-left origin). Tauri reports the tray
//! icon in pixels of the display that holds it, so the display is found first, then the dropdown
//! is placed in that display's work area.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Runtime, WebviewWindow, WindowEvent};

const TRAY_ID: &str = "dayline";
/// The right-click menu's one item.
const QUIT_ID: &str = "quit";
pub const DROPDOWN: &str = "dropdown";
/// Sent to the dropdown each time it is shown; the page picks a new hello on it.
pub const DROPDOWN_SHOWN: &str = "dropdown-shown";
/// Sent to the dropdown every five minutes, shown or not; the page syncs on it when its own timer has not.
pub const SYNC_BEAT: &str = "sync-beat";
/// As often as the page's own timer (REFRESH_MS).
const BEAT_EVERY: Duration = Duration::from_secs(300);
/// Sent after a beat, every other second for 40 seconds: a hidden page on macOS 13 sleeps again within seconds of an
/// event, with its sync half done. Measured: a 20-second sync never finished without these, and always did with them.
pub const STAY_AWAKE: &str = "stay-awake";
const NUDGES: u32 = 20;
const NUDGE_EVERY: Duration = Duration::from_secs(2);
/// Space between the menu bar and the top of the dropdown, in points.
const GAP: f64 = 6.0;
/// Space kept clear between the dropdown and the sides and bottom of the work area, in points.
const MARGIN: f64 = 8.0;
/// The collapsed size before the page has measured itself, in points.
const COLLAPSED: (f64, f64) = (540.0, 470.0);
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
    /// The size Dayline last set the window to, in points: a resize to any other size is the user's.
    placed: Mutex<Option<(f64, f64)>>,
    /// Expanded: the user may resize it by its edges.
    resizable: AtomicBool,
    /// The resize state last applied to the window, so an unchanged one is not applied again.
    applied: Mutex<Option<Applied>>,
    /// Pinned: stays open when it loses focus.
    pinned: AtomicBool,
}

impl Default for Dropdown {
    fn default() -> Self {
        Self {
            hidden_at: Mutex::new(None),
            tray: Mutex::new(None),
            size: Mutex::new(COLLAPSED),
            placed: Mutex::new(None),
            resizable: AtomicBool::new(false),
            applied: Mutex::new(None),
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

/// The smallest the expanded dropdown can be resized to, in points.
pub const MIN_EXPANDED: (f64, f64) = (820.0, 520.0);
/// Sizes within this many points are the same: macOS rounds a window's frame.
const SAME_SIZE: f64 = 1.0;

/// The room under the icon: the widest and tallest the dropdown can be there, inside the work area's margins.
pub fn room(tray: Area, work: Area) -> (f64, f64) {
    let top = dropdown_top(tray).max(work.y);
    ((work.width - 2.0 * MARGIN).max(0.0), (work.y + work.height - MARGIN - top).max(0.0))
}

/// Where the dropdown goes: its top edge under the icon, centred on it, kept inside the work
/// area, and shrunk to fit when the asked size is wider or taller than the room there.
pub fn place(tray: Area, width: f64, height: f64, work: Area) -> Area {
    let top = dropdown_top(tray).max(work.y);
    let (room_w, room_h) = room(tray, work);
    let (width, height) = (width.min(room_w).max(0.0), height.min(room_h).max(0.0));
    let x = (tray.x + tray.width / 2.0 - width / 2.0).clamp(work.x + MARGIN, right_edge(width, work));
    Area { x, y: top, width, height }
}

/// The furthest right a dropdown this wide may start, and never left of the work area's margin.
fn right_edge(width: f64, work: Area) -> f64 {
    (work.x + work.width - MARGIN - width).max(work.x + MARGIN)
}

/// The expanded dropdown's size limits, in points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Limits {
    pub min: (f64, f64),
    pub max: (f64, f64),
}

/// How far the dropdown may be resized: expanded, from the minimum (or the whole room, when the room is
/// smaller) up to the room under the icon; collapsed, not at all, since "Your day" fits its content.
pub fn limits(resizable: bool, tray: Area, work: Area) -> Option<Limits> {
    if !resizable {
        return None;
    }
    let max = room(tray, work);
    Some(Limits { min: (MIN_EXPANDED.0.min(max.0), MIN_EXPANDED.1.min(max.1)), max })
}

/// The expanded size the page asks for, raised to the minimum; `place` then shrinks it to the room.
pub fn expanded_size(width: f64, height: f64) -> (f64, f64) {
    (width.max(MIN_EXPANDED.0), height.max(MIN_EXPANDED.1))
}

/// Where the dropdown goes after the user resized it: its top back under the icon, its size within the
/// limits, and x where the user left it, only clamped to the work area (a left-edge drag grows it leftward).
pub fn settle(window: Area, tray: Area, work: Area) -> Area {
    let Some(Limits { min, max }) = limits(true, tray, work) else { return window };
    let width = window.width.clamp(min.0, max.0);
    let height = window.height.clamp(min.1, max.1);
    let x = window.x.clamp(work.x + MARGIN, right_edge(width, work));
    Area { x, y: dropdown_top(tray).max(work.y), width, height }
}

/// Whether the page asks for the expanded size the window already has: the page saving a size the user
/// dragged to asks for it again, and placing it anew would pull a window grown leftward back under the icon.
pub fn already_there(was_resizable: bool, was: (f64, f64), resizable: bool, asked: (f64, f64)) -> bool {
    was_resizable && resizable && !user_resized(Some(was), asked)
}

/// Whether the window's size is the user's resize, not the one Dayline last placed it at.
pub fn user_resized(placed: Option<(f64, f64)>, now: (f64, f64)) -> bool {
    placed.is_none_or(|(w, h)| (w - now.0).abs() > SAME_SIZE || (h - now.1).abs() > SAME_SIZE)
}

/// The largest expanded size kept without a known display, in points: no screen is this big.
pub const MAX_EXPANDED: f64 = 10_000.0;

/// Whether two frames are the same, to within the rounding macOS applies to a window's frame.
pub fn same_frame(a: Area, b: Area) -> bool {
    [(a.x, b.x), (a.y, b.y), (a.width, b.width), (a.height, b.height)].iter().all(|(p, q)| (p - q).abs() <= SAME_SIZE)
}

/// Where a window the user resized to `now` goes: settled under the icon on the display that holds it, or,
/// with no known icon, left in place at a size raised to the minimum and capped at MAX_EXPANDED. None when
/// `now` is the size Dayline placed it at, so its own resizes are never taken for the user's.
pub fn resolve_resize(placed: Option<(f64, f64)>, now: Area, spot: Option<(Display, Area)>) -> Option<Area> {
    if !user_resized(placed, (now.width, now.height)) {
        return None;
    }
    Some(match spot {
        Some((d, icon)) => settle(now, icon, d.work),
        None => {
            let (width, height) = expanded_size(now.width.min(MAX_EXPANDED), now.height.min(MAX_EXPANDED));
            Area { width, height, ..now }
        }
    })
}

/// The window's resize state as last applied: whether its edges resize, and its min and max sizes in points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Applied {
    pub resizable: bool,
    pub min: Option<(f64, f64)>,
    pub max: Option<(f64, f64)>,
}

/// One change to the window's resize state.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    Resizable(bool),
    Min(Option<(f64, f64)>),
    Max(Option<(f64, f64)>),
}

/// The resize state wanted: expanded, resizable within the limits under the icon (with no known icon, only
/// the minimum); collapsed, not resizable and unconstrained.
pub fn wanted(resizable: bool, spot: Option<(Display, Area)>) -> Applied {
    if !resizable {
        return Applied { resizable: false, min: None, max: None };
    }
    let limits = spot.and_then(|(d, icon)| limits(true, icon, d.work));
    Applied { resizable: true, min: Some(limits.map_or(MIN_EXPANDED, |l| l.min)), max: limits.map(|l| l.max) }
}

/// The changes from `was` to `next`, split around setting the window's frame, and only those that change
/// something: changing whether the window resizes resets macOS's first responder (tao re-makes its own view
/// first responder, taking keyboard focus from the page), so an unchanged state is never applied again.
/// Collapsing loosens before the frame shrinks; expanding tightens after the frame grows, so a minimum never
/// stretches the old, smaller frame on its way (tao resizes a window below a new minimum up to it).
pub fn plan(was: Option<Applied>, next: Applied) -> (Vec<Step>, Vec<Step>) {
    let mut steps = Vec::new();
    if was.is_none_or(|w| w.max != next.max) {
        steps.push(Step::Max(next.max));
    }
    if was.is_none_or(|w| w.min != next.min) {
        steps.push(Step::Min(next.min));
    }
    if was.is_none_or(|w| w.resizable != next.resizable) {
        steps.push(Step::Resizable(next.resizable));
    }
    if next.resizable { (Vec::new(), steps) } else { (steps, Vec::new()) }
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

/// The display holding the remembered tray icon, and the icon in its points.
fn tray_spot<R: Runtime>(app: &AppHandle<R>) -> Option<(Display, Area)> {
    let tray = app.state::<Dropdown>().tray.lock().ok().and_then(|t| *t)?;
    tray_display(tray, &displays(app))
}

/// Applies resize-state changes. A change to whether the window resizes takes keyboard focus from the page
/// (see `plan`), so the page's webview is focused again after one: `Webview::set_focus`, which wry turns into
/// `makeFirstResponder` on the WKWebView. `WebviewWindow::set_focus` only makes the window key.
fn apply<R: Runtime>(window: &WebviewWindow<R>, steps: &[Step]) {
    let size = |s: Option<(f64, f64)>| s.map(|(w, h)| LogicalSize::new(w, h));
    for step in steps {
        let _ = match *step {
            Step::Max(max) => window.set_max_size(size(max)),
            Step::Min(min) => window.set_min_size(size(min)),
            Step::Resizable(on) => window.set_resizable(on),
        };
    }
    if steps.iter().any(|s| matches!(s, Step::Resizable(_))) {
        let webview: &tauri::Webview<R> = window.as_ref();
        let _ = webview.set_focus();
    }
}

/// Sets the window to `at` and remembers that size as Dayline's own, not a user's resize.
fn put<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>, at: Area) {
    let _ = window.set_size(LogicalSize::new(at.width, at.height));
    let _ = window.set_position(LogicalPosition::new(at.x, at.y));
    if let Ok(mut placed) = app.state::<Dropdown>().placed.lock() {
        *placed = Some((at.width, at.height));
    }
}

/// Sizes the dropdown and anchors it under the tray icon, resizable by its edges when expanded. Without a
/// known icon, it only resizes. Tauri has no animated resize, so the change snaps.
fn place_window<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>) {
    let state = app.state::<Dropdown>();
    let (width, height) = state.size.lock().map(|s| *s).unwrap_or(COLLAPSED);
    let spot = tray_spot(app);
    let next = wanted(state.resizable.load(Ordering::Relaxed), spot);
    let Ok(mut applied) = state.applied.lock() else { return };
    let (before, after) = plan(*applied, next);
    *applied = Some(next);
    drop(applied);
    apply(window, &before);
    match spot.map(|(d, icon)| place(icon, width, height, d.work)) {
        Some(a) => put(app, window, a),
        None => {
            let _ = window.set_size(LogicalSize::new(width, height));
            if let Ok(mut placed) = state.placed.lock() {
                *placed = Some((width, height));
            }
        }
    }
    apply(window, &after);
}

/// Shows the dropdown. Only a show of a hidden dropdown is announced: reopening the app or the
/// sign-in show can reach an already open dropdown, and that must not count as a new show.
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

/// Keeps the hidden dropdown syncing on macOS 13, which pauses a hidden page's timers and has no setting against it
/// (from macOS 14 `backgroundThrottling` in tauri.conf.json is that setting). An event wakes the page.
pub fn start_beat<R: Runtime>(app: &AppHandle<R>) {
    beat(app.clone(), BEAT_EVERY - NUDGE_EVERY * NUDGES, NUDGE_EVERY);
}

/// `rest`, then a beat and its nudges, over and over.
fn beat<R: Runtime>(app: AppHandle<R>, rest: Duration, nudge: Duration) {
    std::thread::spawn(move || loop {
        std::thread::sleep(rest);
        let _ = app.emit_to(DROPDOWN, SYNC_BEAT, ());
        for _ in 0..NUDGES {
            std::thread::sleep(nudge);
            let _ = app.emit_to(DROPDOWN, STAY_AWAKE, ());
        }
    });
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

    // A right click on the icon gives the usual menu-bar app menu: Quit. A left click still opens the dropdown.
    let quit = MenuItem::with_id(app, QUIT_ID, "Quit Dayline", true, Some("CmdOrCtrl+Q"))?;
    let menu = Menu::with_items(app, &[&quit])?;

    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(icon(false))
        .tooltip("Dayline")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if event.id() == QUIT_ID {
                app.exit(0);
            }
        })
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

/// The page asks for a size in points: its measured height when collapsed, the full app when expanded (its
/// remembered size, raised to the minimum). Expanded, the user may resize it by its edges; collapsed, not.
#[tauri::command]
pub fn dropdown_set_size<R: Runtime>(app: AppHandle<R>, width: f64, height: f64, resizable: bool) -> Result<(), String> {
    if !(width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0) {
        return Err("The dropdown size is not valid".to_string());
    }
    let state = app.state::<Dropdown>();
    let asked = if resizable { expanded_size(width, height) } else { (width, height) };
    let was_resizable = state.resizable.swap(resizable, Ordering::Relaxed);
    let Ok(mut size) = state.size.lock() else { return Err("The dropdown size is not readable".to_string()) };
    let unchanged = already_there(was_resizable, *size, resizable, asked);
    *size = asked;
    drop(size);
    if unchanged {
        return Ok(());
    }
    let window = app.get_webview_window(DROPDOWN).ok_or("The dropdown is missing")?;
    place_window(&app, &window);
    Ok(())
}

/// What the page learns once a resize has gone still, as `{ kind: "held" }` or
/// `{ kind: "settled", width, height }`.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Resized {
    /// The mouse button is still down: the user paused mid-drag. The page asks again later.
    Held,
    /// The user's resize, settled; the page saves this size.
    Settled { width: f64, height: f64 },
}

/// Whether a mouse button is down anywhere, read from AppKit's global state (any thread may ask).
fn mouse_held() -> bool {
    #[cfg(target_os = "macos")]
    {
        objc2_app_kit::NSEvent::pressedMouseButtons() != 0
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// The page calls this once a resize has been still for a moment. While the mouse button is held the drag
/// has only paused, so nothing moves and the page asks again. Otherwise a size the user dragged to is kept
/// within the limits, put back under the icon (top fixed, x clamped to the work area) and remembered for the
/// next show; the page gets it back to save. Dayline's own resizes, and any while collapsed, give nothing.
#[tauri::command]
pub fn dropdown_resized<R: Runtime>(app: AppHandle<R>) -> Result<Option<Resized>, String> {
    resized(&app, mouse_held())
}

fn resized<R: Runtime>(app: &AppHandle<R>, held: bool) -> Result<Option<Resized>, String> {
    let state = app.state::<Dropdown>();
    if !state.resizable.load(Ordering::Relaxed) {
        return Ok(None);
    }
    if held {
        return Ok(Some(Resized::Held));
    }
    let window = app.get_webview_window(DROPDOWN).ok_or("The dropdown is missing")?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let at = window.outer_position().map_err(|e| e.to_string())?.to_logical::<f64>(scale);
    let size = window.inner_size().map_err(|e| e.to_string())?.to_logical::<f64>(scale);
    let now = Area { x: at.x, y: at.y, width: size.width, height: size.height };
    let placed = state.placed.lock().ok().and_then(|p| *p);
    let Some(settled) = resolve_resize(placed, now, tray_spot(app)) else { return Ok(None) };
    if same_frame(settled, now) {
        if let Ok(mut placed) = state.placed.lock() {
            *placed = Some((now.width, now.height));
        }
    } else {
        put(app, &window, settled);
    }
    if let Ok(mut size) = state.size.lock() {
        *size = (settled.width, settled.height);
    }
    Ok(Some(Resized::Settled { width: settled.width, height: settled.height }))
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

/// Restarts Dayline, once an update is installed: the new version opens in its place.
#[tauri::command]
pub fn app_restart<R: Runtime>(app: AppHandle<R>) {
    app.restart();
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
    fn the_beat_reaches_the_dropdown_again_and_again() {
        use tauri::Listener;

        let app = tauri::test::mock_app();
        let dropdown = tauri::WebviewWindowBuilder::new(&app, DROPDOWN, Default::default()).build().unwrap();
        let (tell, told) = std::sync::mpsc::channel();
        for name in [SYNC_BEAT, STAY_AWAKE] {
            let tell = tell.clone();
            dropdown.listen(name, move |_| { let _ = tell.send(name); });
        }

        beat(app.handle().clone(), Duration::from_millis(10), Duration::from_millis(1));
        // Each beat, then its nudges, then the next.
        for _ in 0..2 {
            assert_eq!(told.recv_timeout(Duration::from_secs(10)), Ok(SYNC_BEAT));
            for _ in 0..NUDGES {
                assert_eq!(told.recv_timeout(Duration::from_secs(10)), Ok(STAY_AWAKE));
            }
        }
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

    #[test]
    fn a_resize_while_collapsed_is_not_remembered() {
        let app = tauri::test::mock_app();
        app.manage(Dropdown::default());
        tauri::WebviewWindowBuilder::new(&app, DROPDOWN, Default::default()).build().unwrap();
        dropdown_set_size(app.handle().clone(), 560.0, 470.0, false).unwrap();
        assert_eq!(resized(app.handle(), false), Ok(None));
    }

    #[test]
    fn a_users_resize_is_settled_remembered_and_returned() {
        let app = tauri::test::mock_app();
        app.manage(Dropdown::default());
        tauri::WebviewWindowBuilder::new(&app, DROPDOWN, Default::default()).build().unwrap();
        dropdown_set_size(app.handle().clone(), 1100.0, 720.0, true).unwrap();
        // The mock window reports 0x0 at the origin, a size Dayline never placed: the user's. With no known
        // icon it is kept where it is, raised to the minimum.
        assert_eq!(resized(app.handle(), false), Ok(Some(Resized::Settled { width: 820.0, height: 520.0 })));
        let state = app.state::<Dropdown>();
        assert_eq!(*state.size.lock().unwrap(), (820.0, 520.0));
        assert_eq!(*state.placed.lock().unwrap(), Some((820.0, 520.0)));
    }

    #[test]
    fn a_resize_paused_with_the_mouse_held_is_left_alone() {
        let app = tauri::test::mock_app();
        app.manage(Dropdown::default());
        tauri::WebviewWindowBuilder::new(&app, DROPDOWN, Default::default()).build().unwrap();
        dropdown_set_size(app.handle().clone(), 1100.0, 720.0, true).unwrap();
        assert_eq!(resized(app.handle(), true), Ok(Some(Resized::Held)));
        assert_eq!(*app.state::<Dropdown>().size.lock().unwrap(), (1100.0, 720.0));
    }

    #[test]
    fn it_tells_the_page_held_or_settled_by_kind() {
        assert_eq!(serde_json::to_value(Resized::Held).unwrap(), serde_json::json!({ "kind": "held" }));
        assert_eq!(
            serde_json::to_value(Resized::Settled { width: 900.0, height: 600.0 }).unwrap(),
            serde_json::json!({ "kind": "settled", "width": 900.0, "height": 600.0 })
        );
    }

    #[test]
    fn a_users_resize_settles_under_the_icon_and_dayline_own_size_gives_nothing() {
        let spot = Some((laptop(), area(1000.0, 0.0, 30.0, 24.0)));
        let dragged = area(400.0, 10.0, 1000.0, 700.0);
        assert_eq!(resolve_resize(Some((1100.0, 720.0)), dragged, spot), Some(area(400.0, 30.0, 1000.0, 700.0)));
        assert_eq!(resolve_resize(Some((1000.0, 700.0)), dragged, spot), None);
    }

    #[test]
    fn with_no_known_icon_a_resize_is_capped_at_ten_thousand_points() {
        let huge = area(0.0, 0.0, 50_000.0, 30_000.0);
        assert_eq!(resolve_resize(None, huge, None), Some(area(0.0, 0.0, 10_000.0, 10_000.0)));
    }

    #[test]
    fn frames_within_a_point_are_the_same() {
        assert!(same_frame(area(10.0, 30.0, 900.0, 600.0), area(10.6, 29.5, 900.9, 600.4)));
        assert!(!same_frame(area(10.0, 30.0, 900.0, 600.0), area(12.0, 30.0, 900.0, 600.0)));
    }

    #[test]
    fn the_resize_state_is_applied_only_when_it_changes() {
        let spot = Some((laptop(), area(1000.0, 0.0, 30.0, 24.0)));
        let open = wanted(true, spot);
        assert_eq!(open, Applied { resizable: true, min: Some((820.0, 520.0)), max: Some((1496.0, 944.0)) });
        assert_eq!(plan(Some(open), open), (vec![], vec![]));
        let shut = wanted(false, spot);
        assert_eq!(plan(Some(shut), shut), (vec![], vec![]));
        // On another display only the max changes; whether it resizes, and so the focus, is left alone.
        let other = wanted(true, Some((monitor(), area(3800.0, 0.0, 30.0, 25.0))));
        assert_eq!(plan(Some(open), other), (vec![], vec![Step::Max(other.max)]));
    }

    #[test]
    fn expanding_sets_the_minimum_only_after_the_frame_and_collapsing_clears_it_before() {
        let spot = Some((laptop(), area(1000.0, 0.0, 30.0, 24.0)));
        let (open, shut) = (wanted(true, spot), wanted(false, spot));
        let (before, after) = plan(Some(shut), open);
        assert!(before.is_empty());
        assert_eq!(after, vec![Step::Max(open.max), Step::Min(open.min), Step::Resizable(true)]);
        let (before, after) = plan(Some(open), shut);
        assert_eq!(before, vec![Step::Max(None), Step::Min(None), Step::Resizable(false)]);
        assert!(after.is_empty());
        // The first placement applies everything once.
        assert_eq!(plan(None, shut).0.len(), 3);
    }

    #[test]
    fn expanded_a_size_below_the_minimum_is_raised_to_it() {
        let app = tauri::test::mock_app();
        app.manage(Dropdown::default());
        tauri::WebviewWindowBuilder::new(&app, DROPDOWN, Default::default()).build().unwrap();
        dropdown_set_size(app.handle().clone(), 600.0, 400.0, true).unwrap();
        assert_eq!(*app.state::<Dropdown>().size.lock().unwrap(), (820.0, 520.0));
        assert!(app.state::<Dropdown>().resizable.load(Ordering::Relaxed));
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
    fn expanded_it_opens_at_a_remembered_size_under_the_icon() {
        let at = place(area(1000.0, 0.0, 30.0, 24.0), 900.0, 600.0, laptop().work);
        assert_eq!(at, area(1015.0 - 450.0, 30.0, 900.0, 600.0));
    }

    #[test]
    fn a_remembered_size_too_big_for_this_display_shrinks_to_its_work_area() {
        let at = place(area(1000.0, 0.0, 30.0, 24.0), 1700.0, 1300.0, laptop().work);
        assert_eq!(at, area(8.0, 30.0, 1512.0 - 16.0, 982.0 - 8.0 - 30.0));
    }

    #[test]
    fn an_expanded_size_asked_for_is_never_below_the_minimum() {
        assert_eq!(expanded_size(500.0, 300.0), (820.0, 520.0));
        assert_eq!(expanded_size(1300.0, 800.0), (1300.0, 800.0));
    }

    #[test]
    fn expanded_it_resizes_from_the_minimum_up_to_the_work_area_less_its_margins() {
        let l = limits(true, area(1000.0, 0.0, 30.0, 24.0), laptop().work).unwrap();
        assert_eq!(l, Limits { min: (820.0, 520.0), max: (1512.0 - 16.0, 982.0 - 8.0 - 30.0) });
    }

    #[test]
    fn on_a_work_area_smaller_than_the_minimum_the_minimum_is_the_work_area() {
        let tiny = area(0.0, 24.0, 800.0, 476.0);
        let l = limits(true, area(700.0, 0.0, 30.0, 24.0), tiny).unwrap();
        assert_eq!(l, Limits { min: (784.0, 500.0 - 8.0 - 30.0), max: (784.0, 500.0 - 8.0 - 30.0) });
    }

    #[test]
    fn collapsed_it_is_not_resizable() {
        assert_eq!(limits(false, area(1000.0, 0.0, 30.0, 24.0), laptop().work), None);
    }

    #[test]
    fn after_a_resize_the_top_goes_back_under_the_icon_and_x_stays_in_the_work_area() {
        let icon = area(1000.0, 0.0, 30.0, 24.0);
        // Dragged by its top edge: the top went up into the menu bar.
        assert_eq!(settle(area(400.0, 10.0, 1000.0, 700.0), icon, laptop().work), area(400.0, 30.0, 1000.0, 700.0));
        // Grown to the left past the work area's edge.
        assert_eq!(settle(area(-20.0, 30.0, 1000.0, 700.0), icon, laptop().work), area(8.0, 30.0, 1000.0, 700.0));
    }

    #[test]
    fn a_left_edge_drag_keeps_the_window_where_the_user_left_it() {
        let icon = area(1000.0, 0.0, 30.0, 24.0);
        let grown = area(300.0, 30.0, 1200.0, 720.0);
        assert_eq!(settle(grown, icon, laptop().work), grown);
    }

    #[test]
    fn a_resize_is_kept_within_the_minimum_and_the_work_area() {
        let icon = area(1000.0, 0.0, 30.0, 24.0);
        assert_eq!(settle(area(400.0, 30.0, 600.0, 300.0), icon, laptop().work), area(400.0, 30.0, 820.0, 520.0));
        assert_eq!(settle(area(8.0, 30.0, 1600.0, 1000.0), icon, laptop().work), area(8.0, 30.0, 1496.0, 944.0));
    }

    #[test]
    fn asking_again_for_the_expanded_size_it_has_leaves_it_where_it_is() {
        assert!(already_there(true, (1240.0, 800.0), true, (1240.0, 800.0)));
        assert!(!already_there(false, (1240.0, 800.0), true, (1240.0, 800.0)));
        assert!(!already_there(true, (1240.0, 800.0), true, (1100.0, 720.0)));
        assert!(!already_there(true, (1240.0, 800.0), false, (560.0, 470.0)));
        assert!(!already_there(false, (560.0, 470.0), false, (560.0, 470.0)));
    }

    #[test]
    fn only_a_size_other_than_the_one_placed_is_the_users_resize() {
        assert!(!user_resized(Some((1100.0, 720.0)), (1100.0, 720.0)));
        assert!(!user_resized(Some((1100.0, 720.0)), (1100.5, 719.5)));
        assert!(user_resized(Some((1100.0, 720.0)), (1180.0, 720.0)));
        assert!(user_resized(None, (1180.0, 720.0)));
    }

    #[test]
    fn the_tray_icons_are_22_points_at_2x() {
        for img in [icon(false), icon(true)] {
            assert_eq!((img.width(), img.height()), (44, 44));
        }
        assert_ne!(icon(false).rgba(), icon(true).rgba());
    }
}
