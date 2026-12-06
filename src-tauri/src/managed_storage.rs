use std::{
    fs::{self, File, Metadata, OpenOptions},
    io::{ErrorKind, Read, Seek, SeekFrom},
    path::Path,
};

use crate::{has_valid_storage_marker, MANAGED_STORAGE_MARKER, PATCHED_JRE_DIR, SUWAYOMI_JAR_NAME};

const DATABASES: [&str; 2] = ["database.mv.db", "database.mv.db.mv.db"];

#[cfg(windows)]
fn is_link(metadata: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_link(metadata: &Metadata) -> bool {
    metadata.is_symlink()
}

pub(crate) fn ordinary_path(path: &Path, directory: bool) -> Result<bool, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(format!("Could not inspect the library folder: {error}")),
    };
    let expected_type = if directory {
        metadata.is_dir()
    } else {
        metadata.is_file()
    };
    if is_link(&metadata) || !expected_type {
        return Err(format!(
            "Choose a regular library folder without redirected storage entries. Check {}.",
            path.display()
        ));
    }
    Ok(true)
}

#[cfg(windows)]
fn require_folder_write_access(path: &Path) -> Result<(), String> {
    use std::os::windows::fs::OpenOptionsExt;
    const FILE_ADD_FILE: u32 = 2;
    const FILE_ADD_SUBDIRECTORY: u32 = 4;
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    OpenOptions::new()
        .access_mode(FILE_ADD_FILE | FILE_ADD_SUBDIRECTORY)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
        .open(path)
        .map(drop)
        .map_err(|error| {
            format!("The library folder is not writable. Choose another folder. ({error})")
        })
}

#[cfg(not(windows))]
fn require_folder_write_access(path: &Path) -> Result<(), String> {
    if fs::metadata(path)
        .map_err(|error| error.to_string())?
        .permissions()
        .readonly()
    {
        return Err("The library folder is not writable. Choose another folder.".into());
    }
    Ok(())
}

fn has_mvstore_header(path: &Path) -> bool {
    let Ok(mut database) = File::open(path) else {
        return false;
    };
    // MVStore writes two copies of its header, one in each initial 4 KiB block.
    [0, 4096].into_iter().any(|offset| {
        let mut header = [0; 10];
        database.seek(SeekFrom::Start(offset)).is_ok()
            && database.read_exact(&mut header).is_ok()
            && &header == b"H:2,blockS"
    })
}

fn is_legacy_library(root: &Path) -> bool {
    let server_configuration = fs::read_to_string(root.join("server.conf")).is_ok_and(|config| {
        config.lines().any(|line| {
            line.split_once('=').is_some_and(|(key, _)| {
                matches!(
                    key.trim().trim_start_matches("server."),
                    "webUIFlavor" | "initialOpenInBrowserEnabled" | "localSourcePath"
                )
            })
        })
    });
    server_configuration
        && DATABASES
            .iter()
            .any(|name| has_mvstore_header(&root.join(name)))
}

/// Check the selected folder without creating probe files or changing its contents.
/// Returns whether the folder already has a valid ownership marker.
pub(crate) fn validate(root: &Path) -> Result<bool, String> {
    if !root.is_absolute() || root.file_name().is_none() {
        return Err("Choose a library folder inside a drive.".into());
    }
    let mut existing = root;
    while !ordinary_path(existing, true)? {
        existing = existing
            .parent()
            .ok_or("Choose a library folder on an available drive.")?;
    }
    require_folder_write_access(existing)?;
    if existing != root {
        return Ok(false);
    }

    let marked = ordinary_path(&root.join(MANAGED_STORAGE_MARKER), false)?;
    if marked && !has_valid_storage_marker(root) {
        return Err("This folder has an unrecognized Yomikura storage marker. Choose a different library folder.".into());
    }
    for name in ["server.conf", "suwayomi.log", SUWAYOMI_JAR_NAME]
        .into_iter()
        .chain(DATABASES)
    {
        let path = root.join(name);
        if ordinary_path(&path, false)? && name != SUWAYOMI_JAR_NAME {
            OpenOptions::new()
                .write(true)
                .open(&path)
                .map_err(|error| {
                    format!("The library folder is not writable. Check {name}. ({error})")
                })?;
        }
    }
    let has_contents = fs::read_dir(root)
        .and_then(|mut entries| entries.next().transpose())
        .map_err(|error| format!("Could not inspect the library folder: {error}"))?
        .is_some();
    if has_contents && !marked && !is_legacy_library(root) {
        return Err("This folder contains files from another app or an unrecognized library. Choose an empty folder or an existing Yomikura library folder.".into());
    }
    let temp = root.join("runtime-temp");
    if ordinary_path(&temp, true)? {
        require_folder_write_access(&temp)?;
    }
    ordinary_path(&root.join(PATCHED_JRE_DIR), true)?;
    ordinary_path(&root.join("jre"), true)?;
    Ok(marked)
}
