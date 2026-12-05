use crate::desktop_preferences::DesktopState;
use std::sync::atomic::Ordering;
use tauri::{menu::MenuItem, Manager, State, Wry};

pub struct UnreadUpdatesMenu(pub MenuItem<Wry>);

pub fn update_badge(app: &tauri::AppHandle, count: u32) {
    let Some(menu) = app.try_state::<UnreadUpdatesMenu>() else {
        return;
    };
    let label = match count {
        0 => "Updates".to_owned(),
        1..=99 => format!("Updates ({count})"),
        _ => "Updates (99+)".to_owned(),
    };
    let _ = menu.0.set_text(&label);
    if let Some(tray) = app.tray_by_id("reading-room") {
        let _ = tray.set_tooltip(Some(format!("Yomikura · {label}")));
    }
}

#[tauri::command]
pub fn set_unread_updates(
    window: tauri::WebviewWindow,
    desktop: State<'_, DesktopState>,
    count: u32,
) {
    if window.label() == "main" {
        if desktop.locked.load(Ordering::Acquire) && count > 0 {
            return;
        }
        let app = window.app_handle().clone();
        let main = app.clone();
        let _ = app.run_on_main_thread(move || {
            let count = if main.state::<DesktopState>().locked.load(Ordering::Acquire) {
                0
            } else {
                count
            };
            update_badge(&main, count);
        });
    }
}
