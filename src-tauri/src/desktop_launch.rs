use std::ffi::OsStr;
use std::sync::{atomic::Ordering, Mutex};
use tauri::{Emitter, Manager, State};

#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Destination {
    Library,
    Updates,
    Downloads,
}

impl Destination {
    pub fn from_arg(arg: impl AsRef<OsStr>) -> Option<Self> {
        match arg.as_ref().to_str()? {
            "--open=library" => Some(Self::Library),
            "--open=updates" => Some(Self::Updates),
            "--open=downloads" => Some(Self::Downloads),
            _ => None,
        }
    }

    pub fn from_menu(id: &str) -> Option<Self> {
        match id {
            "open-library" => Some(Self::Library),
            "open-updates" => Some(Self::Updates),
            "open-downloads" => Some(Self::Downloads),
            _ => None,
        }
    }
}

pub struct PendingDestination(Mutex<Option<Destination>>);

impl PendingDestination {
    pub fn new(destination: Option<Destination>) -> Self {
        Self(Mutex::new(destination))
    }
}

pub fn show_main_window(app: &tauri::AppHandle, destination: Option<Destination>) {
    if let Some(window) = app.get_webview_window("main") {
        if let Some(destination) = destination {
            if let Ok(mut pending) = app.state::<PendingDestination>().0.lock() {
                *pending = Some(destination);
            }
            let _ = window.emit("yomikura-destination-ready", ());
        }
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn take_desktop_destination(
    window: tauri::WebviewWindow,
    pending: State<'_, PendingDestination>,
    desktop: State<'_, crate::desktop_preferences::DesktopState>,
) -> Option<Destination> {
    let mut pending = pending.0.lock().ok()?;
    if window.label() != "main" || desktop.locked.load(Ordering::Acquire) {
        return None;
    }
    pending.take()
}
