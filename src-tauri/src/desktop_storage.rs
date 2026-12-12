//! Display-only storage facts. No caller-supplied path, enumeration, creation or
//! ownership decisions. Setup must still validate its destination at commit.
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Location {
    path: String,
    available_bytes: Option<u64>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Locations {
    app: Option<Location>,
    default_library: Option<Location>,
    portable: Option<Location>,
    profile: Option<Location>,
    running_library: Option<Location>,
}

#[cfg(windows)]
fn space(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            directory: *const u16,
            available: *mut u64,
            total: *mut u64,
            free: *mut u64,
        ) -> i32;
    }

    let mut wide: Vec<_> = path.as_os_str().encode_wide().collect();
    if wide.contains(&0) {
        return None;
    }
    wide.push(0);
    let mut available = 0;
    // SAFETY: terminated buffer and writable output remain live for this call.
    // The first count takes the calling account's disk quota into account.
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, null_mut(), null_mut()) };
    (ok != 0).then_some(available)
}

#[cfg(windows)]
fn local_drive(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDriveTypeW(root: *const u16) -> u32;
    }
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return false;
    };
    let (Prefix::Disk(drive) | Prefix::VerbatimDisk(drive)) = prefix.kind() else {
        return false;
    };
    let root = [drive as u16, b':' as u16, 92, 0];
    // SAFETY: root is a terminated drive root. Only fixed and removable
    // media are eligible. A mapped network drive also has a drive letter.
    matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3)
}

#[cfg(any(windows, test))]
fn capacity_base(
    path: &Path,
    proposed: bool,
    mut ordinary: impl FnMut(&Path) -> Option<bool>,
) -> Option<&Path> {
    if !path.is_absolute()
        || path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return None;
    }
    let ancestors: Vec<_> = path.ancestors().collect();
    let mut existing = None;
    for parent in ancestors.into_iter().rev() {
        if !ordinary(parent)? {
            return if proposed { existing } else { None };
        }
        existing = Some(parent);
    }
    existing
}

fn inspect(path: &Path, proposed: bool) -> Option<Location> {
    let display = path.to_str()?.to_owned();
    // Skip network/device paths, redirects and missing existing stores. A
    // proposed new directory can show capacity on its nearest existing parent.
    #[cfg(not(windows))]
    let available_bytes = {
        let _ = proposed;
        None
    };
    #[cfg(windows)]
    let available_bytes = (|| {
        if !local_drive(path) {
            return None;
        }
        let base = capacity_base(path, proposed, |dir| {
            super::managed_storage::ordinary_path(dir, true).ok()
        })?;
        space(base)
    })();
    Some(Location {
        path: display,
        available_bytes,
    })
}

#[cfg(windows)]
fn profile_path(window: &tauri::WebviewWindow) -> Option<PathBuf> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment7;
    use windows_core::{Interface, PWSTR};

    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    window
        .with_webview(move |view| {
            let Ok(env) = view.environment().cast::<ICoreWebView2Environment7>() else {
                return;
            };
            let mut path = PWSTR::null();
            // SAFETY: query the calling WebView on its UI thread. take_pwstr
            // copies the string and frees the COM allocation on that same thread.
            if unsafe { env.UserDataFolder(&mut path) }.is_ok() && !path.is_null() {
                let _ = tx.send(PathBuf::from(webview2_com::take_pwstr(path)));
            }
        })
        .ok()?;
    rx.recv_timeout(std::time::Duration::from_secs(2)).ok()
}

#[cfg(not(windows))]
fn profile_path(_: &tauri::WebviewWindow) -> Option<PathBuf> {
    None
}

#[tauri::command]
pub(crate) async fn desktop_storage_locations(
    window: tauri::WebviewWindow,
) -> Result<Locations, String> {
    if window.label() != "main" {
        return Err("Storage details are available in the main window only.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let app = std::env::current_exe()
            .ok()
            .and_then(|file| file.parent().map(Path::to_owned));
        let local = window.path().app_local_data_dir().ok();
        let state = window.state::<super::BackendState>();
        let running = state.backend.lock().ok().and_then(|mut backend| {
            let child = backend.running.as_mut()?;
            if !child.ready || child.verify_listener().is_err() {
                return None;
            }
            Some(child.data_path.clone())
        });
        Locations {
            app: app.as_deref().and_then(|path| inspect(path, false)),
            default_library: local.and_then(|path| inspect(&path.join("server-data"), true)),
            portable: super::get_portable_data_path()
                .ok()
                .and_then(|path| inspect(Path::new(&path), true)),
            profile: profile_path(&window).and_then(|path| inspect(&path, false)),
            running_library: running.as_deref().and_then(|path| inspect(path, false)),
        }
    })
    .await
    .map_err(|_| "Storage details are unavailable.".into())
}

#[tauri::command]
pub(crate) async fn choose_library_location(
    window: tauri::WebviewWindow,
) -> Result<Option<Location>, String> {
    if window.label() != "main" {
        return Err("Choose a folder in the main window.".into());
    }
    let owner = super::folder_dialog_owner(window.app_handle());
    tauri::async_runtime::spawn_blocking(move || {
        Ok(
            super::select_directory_sync("Choose your library folder", owner)?
                .and_then(|path| inspect(Path::new(&path), false)),
        )
    })
    .await
    .map_err(|_| "The folder picker was interrupted.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_library_is_not_created_or_reported_as_present() {
        let missing = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        assert!(inspect(&missing, false).unwrap().available_bytes.is_none());
        let proposed = inspect(&missing, true).unwrap();
        assert_eq!(proposed.path, missing.to_str().unwrap());
        assert!(!missing.exists());
        assert!(inspect(Path::new("relative"), true)
            .unwrap()
            .available_bytes
            .is_none());
    }

    #[test]
    fn checks_ancestors_before_descending_and_only_falls_back_for_new_roots() {
        let parent = std::env::temp_dir().join("example");
        let child = parent.join("child");
        let blocked = |p: &Path| {
            assert_ne!(p, child, "descended through an unavailable parent");
            if p == parent {
                None
            } else {
                Some(true)
            }
        };
        assert!(capacity_base(&child, true, blocked).is_none());
        assert_eq!(
            capacity_base(&child, true, |p| Some(p != child)),
            Some(parent.as_path())
        );
        assert!(capacity_base(&child, false, |p| Some(p != child)).is_none());
        assert!(capacity_base(&child.join(".."), true, |_| panic!("unexpected lookup")).is_none());
    }

    #[cfg(windows)]
    #[test]
    fn rejects_unc_and_device_names_before_lookup() {
        assert!(!local_drive(Path::new(r"\\example\share\books")));
        assert!(!local_drive(Path::new(r"\\.\PhysicalDrive0")));
    }

    #[cfg(windows)]
    #[test]
    fn reads_user_space_on_an_existing_volume() {
        let folder = std::env::temp_dir();
        assert!(space(&folder).is_some());
    }
}
