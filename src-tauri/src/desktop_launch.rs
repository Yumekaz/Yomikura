use std::ffi::OsStr;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicU32, Ordering},
    Mutex,
};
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
    Store(String),
    #[cfg(windows)]
    Search(Option<String>),
    Backup {
        id: u32,
        name: String,
    },
    #[serde(skip_serializing)]
    BackupPath(PathBuf),
}

fn valid_book_token(token: &str) -> bool {
    token.len() == 32
        && token
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn backup_path(value: &str) -> Option<PathBuf> {
    let path = Path::new(value);
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("tachibk"))
    {
        return None;
    }
    #[cfg(windows)]
    if matches!(
        path.components().next(),
        Some(std::path::Component::Prefix(prefix))
            if matches!(prefix.kind(), std::path::Prefix::DeviceNS(_) | std::path::Prefix::Verbatim(_))
    ) {
        return None;
    }
    Some(path.to_owned())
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
            value => {
                if let Some(token) = value.strip_prefix("--open-book=") {
                    valid_book_token(token).then(|| Self::Book(token.to_owned()))
                } else if let Some(path) = value.strip_prefix("--open-backup=") {
                    backup_path(path).map(Self::BackupPath)
                } else if value
                    .get(..9)
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("yomikura:"))
                {
                    Some(Self::Store(if value.len() <= 8192 {
                        value.to_owned()
                    } else {
                        String::new()
                    }))
                } else {
                    None
                }
            }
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

pub struct PendingDestination {
    destination: Mutex<Option<Destination>>,
    backup: Mutex<Option<(u32, PathBuf)>>,
    next_backup: AtomicU32,
}

impl PendingDestination {
    pub fn new(destination: Option<Destination>) -> Self {
        Self {
            destination: Mutex::new(destination),
            backup: Mutex::new(None),
            next_backup: AtomicU32::new(1),
        }
    }
}

pub fn show_main_window(app: &tauri::AppHandle, destination: Option<Destination>) {
    if let Some(window) = app.get_webview_window("main") {
        if let Some(destination) = destination {
            if let Ok(mut pending) = app.state::<PendingDestination>().destination.lock() {
                *pending = Some(destination);
            }
            let _ = window.emit("yomikura-destination-ready", ());
        }
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(windows)]
pub fn search_copied_title(app: &tauri::AppHandle) {
    let state = app.state::<crate::desktop_preferences::DesktopState>();
    let destination = if state.locked.load(Ordering::Acquire) {
        None
    } else {
        Some(Destination::Search(crate::clipboard_title::read_title()))
    };
    show_main_window(app, destination);
}

#[tauri::command]
pub fn take_desktop_destination(
    window: tauri::WebviewWindow,
    pending: State<'_, PendingDestination>,
    desktop: State<'_, crate::desktop_preferences::DesktopState>,
) -> Option<Destination> {
    if window.label() != "main" || desktop.locked.load(Ordering::Acquire) {
        return None;
    }
    let destination = pending.destination.lock().ok()?.take()?;
    if let Destination::BackupPath(path) = destination {
        let id = pending.next_backup.fetch_add(1, Ordering::Relaxed);
        let name = path.file_name()?.to_str()?.to_owned();
        *pending.backup.lock().ok()? = Some((id, path));
        Some(Destination::Backup { id, name })
    } else {
        Some(destination)
    }
}

fn read_backup(path: PathBuf) -> Result<tauri::ipc::Response, String> {
    // Match the limit enforced by the existing manual file picker.
    const LIMIT: u64 = 512 * 1024 * 1024;
    let unreadable = "The opened backup file could not be read.";
    let meta = std::fs::metadata(&path).map_err(|_| unreadable)?;
    if !meta.is_file() || meta.len() < 2 || meta.len() > LIMIT {
        return Err(unreadable.into());
    }
    let file = std::fs::File::open(&path).map_err(|_| unreadable)?;
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| unreadable)?;
    if bytes.len() as u64 != meta.len() {
        return Err(unreadable.into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn read_opened_backup(
    window: tauri::WebviewWindow,
    pending: State<'_, PendingDestination>,
    desktop: State<'_, crate::desktop_preferences::DesktopState>,
    id: u32,
) -> Result<tauri::ipc::Response, String> {
    if window.label() != "main" || desktop.locked.load(Ordering::Acquire) {
        return Err("Unlock Yomikura before reading the opened file.".into());
    }
    let path = {
        let mut backup = pending
            .backup
            .lock()
            .map_err(|_| "The opened backup is unavailable.")?;
        if backup
            .as_ref()
            .is_some_and(|(requested, _)| *requested == id)
        {
            backup.take().map(|(_, path)| path).unwrap()
        } else {
            return Err("Open the backup file again to review it.".into());
        }
    };
    tauri::async_runtime::spawn_blocking(move || read_backup(path))
        .await
        .map_err(|_| "The backup reader stopped.".to_owned())?
}

#[tauri::command]
pub fn discard_opened_backup(
    window: tauri::WebviewWindow,
    pending: State<'_, PendingDestination>,
    id: u32,
) {
    if window.label() == "main" {
        if let Ok(mut backup) = pending.backup.lock() {
            if backup
                .as_ref()
                .is_some_and(|(requested, _)| *requested == id)
            {
                backup.take();
            }
        }
    }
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

    #[test]
    fn external_inputs_use_separate_routes() {
        let file = std::env::temp_dir().join("Library.TACHIBK");
        assert!(
            matches!(Destination::from_arg(format!("--open-backup={}", file.display())), Some(Destination::BackupPath(path)) if path == file)
        );
        assert!(Destination::from_arg("--open-backup=relative.tachibk").is_none());
        assert!(matches!(
            Destination::from_arg("yomikura://extension-store?url=placeholder"),
            Some(Destination::Store(_))
        ));
    }
}
