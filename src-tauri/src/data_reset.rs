use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

use crate::{has_valid_storage_marker, MANAGED_STORAGE_MARKER, MANAGED_STORAGE_RECORD};

const SETTINGS_FILES: &[&str] = &[
    "yomikura-settings.json",
    "yomikura-settings.json.pending",
    "desktop-window-preferences.json",
    "reader-export-directory.json",
    ".window-state.json",
];

fn ordinary_path(path: &Path, directory: bool) -> Result<bool, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(format!("Could not check {}: {error}", path.display())),
    };
    #[cfg(windows)]
    let reparse = {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    };
    #[cfg(not(windows))]
    let reparse = metadata.is_symlink();
    if reparse || directory && !metadata.is_dir() || !directory && !metadata.is_file() {
        return Err(format!(
            "Reset could not confirm what owns {}.",
            path.display()
        ));
    }
    Ok(true)
}

pub(crate) fn wipe_targets(config: &Path, data: &Path) -> Result<Vec<PathBuf>, String> {
    ordinary_path(config, true)?;
    ordinary_path(data, true)?;
    let default_library = data.join("server-data");
    let mut targets = Vec::new();
    for name in SETTINGS_FILES {
        let path = config.join(name);
        if ordinary_path(&path, false)? {
            targets.push(path);
        }
    }
    let has_default = ordinary_path(&default_library, true)?;
    if has_default {
        if !ordinary_path(&default_library.join(MANAGED_STORAGE_MARKER), false)?
            || !has_valid_storage_marker(&default_library)
        {
            return Err("The default library folder could not be verified. Reset settings to keep its contents and choose it again.".into());
        }
    }
    let backups = data.join("library-backups");
    if ordinary_path(&backups, true)? {
        check_library_overlap(config, &backups, false)?;
        targets.push(backups);
    }
    if has_default {
        check_library_overlap(config, &default_library, true)?;
        targets.push(default_library);
    }
    Ok(targets)
}

fn check_library_overlap(config: &Path, target: &Path, is_default: bool) -> Result<(), String> {
    let registrations = config.join(MANAGED_STORAGE_RECORD);
    if !ordinary_path(&registrations, false)? {
        return Ok(());
    }
    let target = target.canonicalize().map_err(|error| error.to_string())?;
    let registrations = fs::read_to_string(registrations).map_err(|error| error.to_string())?;
    for path in registrations
        .lines()
        .filter_map(|path| Path::new(path).canonicalize().ok())
    {
        if is_default && path == target {
            continue;
        }
        if path.starts_with(&target) || target.starts_with(&path) {
            return Err("A reset folder overlaps a registered custom library. Use Reset settings to keep both folders.".into());
        }
    }
    Ok(())
}

pub(crate) struct StagedWipe(Vec<(PathBuf, PathBuf)>);

impl StagedWipe {
    pub(crate) fn stage(targets: &[PathBuf]) -> Result<Self, String> {
        let mut stage = Self(Vec::new());
        let suffix = uuid::Uuid::new_v4();
        for (index, target) in targets.iter().enumerate() {
            let moved = target.with_file_name(format!(".yomikura-wipe-{suffix}-{index}"));
            if let Err(error) = fs::rename(target, &moved) {
                let blocked = format!(
                    "Close anything using {} and try the wipe again. {error}",
                    target.display()
                );
                return Err(stage.restore_after(blocked));
            }
            stage.0.push((target.clone(), moved));
        }
        Ok(stage)
    }

    pub(crate) fn restore_after(self, mut error: String) -> String {
        for (target, moved) in self.0.into_iter().rev() {
            if target.exists() || fs::rename(&moved, &target).is_err() {
                error.push_str(&format!(" Data is retained at {}.", moved.display()));
            }
        }
        error
    }

    pub(crate) fn remove(self) -> Result<(), String> {
        let mut retained = Vec::new();
        for (_, moved) in self.0 {
            let result = if moved.is_dir() {
                fs::remove_dir_all(&moved)
            } else {
                fs::remove_file(&moved)
            };
            if result.is_err() {
                retained.push(moved.display().to_string());
            }
        }
        if retained.is_empty() {
            Ok(())
        } else {
            Err(format!(
                "The reading window was cleared. Some files could not be removed and remain at {}.",
                retained.join(", ")
            ))
        }
    }
}

#[cfg(windows)]
pub(crate) fn clear_webview(window: &tauri::WebviewWindow) -> Result<(), String> {
    use webview2_com::{
        ClearBrowsingDataCompletedHandler,
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Profile2, ICoreWebView2_13},
    };
    use windows_core::Interface;
    let (sender, finished) = std::sync::mpsc::sync_channel(1);
    window
        .with_webview(move |webview| {
            let completed = sender.clone();
            let clear = unsafe {
                (|| {
                    let engine: ICoreWebView2_13 = webview.controller().CoreWebView2()?.cast()?;
                    let profile: ICoreWebView2Profile2 = engine.Profile()?.cast()?;
                    profile.ClearBrowsingDataAll(&ClearBrowsingDataCompletedHandler::create(
                        Box::new(move |status| {
                            let _ = completed.send(status.map_err(|error| error.to_string()));
                            Ok(())
                        }),
                    ))
                })()
            };
            if let Err(error) = clear {
                let _ = sender.send(Err(error.to_string()));
            }
        })
        .map_err(|error| error.to_string())?;
    finished.recv_timeout(std::time::Duration::from_secs(15))
        .map_err(|_| "Windows could not confirm the reading window was cleared. Restart Yomikura and try again.".to_string())?
}

#[cfg(not(windows))]
pub(crate) fn clear_webview(window: &tauri::WebviewWindow) -> Result<(), String> {
    window
        .clear_all_browsing_data()
        .map_err(|error| error.to_string())
}
