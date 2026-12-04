use std::ffi::OsStr;
use std::sync::{atomic::Ordering, Mutex};
use tauri::{Emitter, Manager, State};

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Destination {
    Library,
    Updates,
    History,
    Discover,
    Extensions,
    Downloads,
    Book(String),
}

fn valid_book_token(token: &str) -> bool {
    token.len() == 32
        && token
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

impl Destination {
    pub fn from_arg(arg: impl AsRef<OsStr>) -> Option<Self> {
        match arg.as_ref().to_str()? {
            "--open=library" => Some(Self::Library),
            "--open=updates" => Some(Self::Updates),
            "--open=history" => Some(Self::History),
            "--open=discover" => Some(Self::Discover),
            "--open=extensions" => Some(Self::Extensions),
            "--open=downloads" => Some(Self::Downloads),
            value => value
                .strip_prefix("--open-book=")
                .filter(|token| valid_book_token(token))
                .map(|token| Self::Book(token.to_owned())),
        }
    }

    pub fn from_menu(id: &str) -> Option<Self> {
        match id {
            "open-library" => Some(Self::Library),
            "open-updates" => Some(Self::Updates),
            "open-history" => Some(Self::History),
            "open-discover" => Some(Self::Discover),
            "open-extensions" => Some(Self::Extensions),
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

#[tauri::command]
pub async fn save_book_shortcut(
    window: tauri::WebviewWindow,
    desktop: State<'_, crate::desktop_preferences::DesktopState>,
    token: String,
    title: String,
) -> Result<bool, String> {
    if window.label() != "main"
        || desktop.locked.load(Ordering::Acquire)
        || !valid_book_token(&token)
    {
        return Err("The shortcut could not be saved.".into());
    }
    #[cfg(target_os = "windows")]
    {
        let owner = crate::folder_dialog_owner(window.app_handle());
        tauri::async_runtime::spawn_blocking(move || {
            crate::native_folders::save_book_shortcut(owner, &token, &title)
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = title;
        Err("Save a Windows shortcut from the Windows app.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn book_arguments_accept_only_a_fixed_length_local_token() {
        let token = "0123456789abcdef0123456789abcdef";
        assert!(
            matches!(Destination::from_arg(format!("--open-book={token}")), Some(Destination::Book(value)) if value == token)
        );
        assert!(Destination::from_arg("--open-book=1").is_none());
        assert!(Destination::from_arg(format!("--open-book={token} --open=history")).is_none());
    }
}
