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

pub(crate) struct Registration {
    pub existing_records: String,
    pub registered: bool,
    pub marked: bool,
}

// Compare saved spellings without resolving paths on absent or reassigned drives.
// Registration is evidence of prior use, not proof of volume or database identity.
#[cfg(windows)]
fn registration_key(path: &Path) -> std::path::PathBuf {
    let path = path.to_string_lossy().replace('/', "\\").to_uppercase();
    let path = path.replacen(r"\\?\UNC\", r"\\", 1);
    let path = Path::new(path.strip_prefix(r"\\?\").unwrap_or(&path));
    let mut key = std::path::PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::ParentDir => {
                key.pop();
            }
            std::path::Component::Normal(name) => {
                key.push(name.to_string_lossy().trim_end_matches([' ', '.']))
            }
            _ => key.push(component),
        }
    }
    key
}

#[cfg(not(windows))]
fn registration_key(path: &Path) -> &Path {
    path
}

pub(crate) fn validate(config_dir: &Path, root: &Path) -> Result<Registration, String> {
    let record = config_dir.join(crate::MANAGED_STORAGE_RECORD);
    let existing_records = if ordinary_path(&record, false)? {
        fs::read_to_string(record)
            .map_err(|error| format!("Could not read the registered library folders: {error}"))?
    } else {
        String::new()
    };
    let key = registration_key(root);
    let registered = existing_records
        .trim_start_matches('\u{feff}')
        .lines()
        .any(|line| registration_key(Path::new(line)) == key);
    let marked = inspect(root, registered)?;
    Ok(Registration {
        existing_records,
        registered,
        marked,
    })
}

/// A valid marker also covers a first setup interrupted before database creation.
fn inspect(root: &Path, registered: bool) -> Result<bool, String> {
    const UNAVAILABLE: &str = "The saved library folder is missing or empty. Reconnect the original drive or choose a different library folder.";
    if !root.is_absolute() || root.file_name().is_none() {
        return Err("Choose a library folder inside a drive.".into());
    }
    let mut existing = root;
    while !ordinary_path(existing, true)? {
        if registered {
            return Err(UNAVAILABLE.into());
        }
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
    if !has_contents && registered {
        return Err(UNAVAILABLE.into());
    }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{prepare_managed_storage_at as prepare, MANAGED_STORAGE_RECORD};

    #[test]
    fn registered_missing_or_empty_folder_is_never_initialized() {
        let base = std::env::temp_dir().join(format!("yomi-reconnect-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&base).unwrap();
        let record = base.join(MANAGED_STORAGE_RECORD);
        let root = base.join("saved");
        let saved = format!(
            "\u{feff}{}\r\n{}",
            root.display(),
            base.join("other").display()
        );
        fs::write(&record, &saved).unwrap();
        let check = || {
            assert!(validate(&base, &root).is_err());
            assert!(prepare(&base, &root)
                .unwrap_err()
                .contains("missing or empty"));
            assert_eq!(fs::read_to_string(&record).unwrap(), saved);
        };
        check();
        assert!(!root.try_exists().unwrap());
        fs::create_dir(&root).unwrap();
        check();
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);

        // Restoring a recognized pre-marker library must unblock the same registration.
        fs::write(root.join("server.conf"), "server.webUIFlavor = WebUI").unwrap();
        let database = root.join(DATABASES[0]);
        fs::write(&database, b"H:2,blockS").unwrap();
        let digest = crate::sha256_file(&database).unwrap();
        prepare(&base, &root).unwrap();
        assert!(has_valid_storage_marker(&root));
        assert_eq!(crate::sha256_file(&database).unwrap(), digest);
        assert_eq!(fs::read_to_string(&record).unwrap(), saved);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn new_default_and_empty_portable_setup_can_resume_before_database_creation() {
        let base = std::env::temp_dir().join(format!("yomi-setup-{}", uuid::Uuid::new_v4()));
        let config = base.join("config");
        let record = config.join(MANAGED_STORAGE_RECORD);
        let default = base.join("server-data");
        let portable = base.join("YomikuraPortable");
        validate(&config, &default).unwrap();
        assert!(!base.try_exists().unwrap());
        prepare(&config, &default).unwrap();
        fs::create_dir(&portable).unwrap();
        prepare(&config, &portable).unwrap();
        for path in [&default, &portable] {
            let marker = path.join(MANAGED_STORAGE_MARKER);
            assert!(has_valid_storage_marker(path));
            let original = format!("{}\n", crate::MANAGED_STORAGE_MARKER_CONTENT);
            fs::write(&marker, &original).unwrap();
            prepare(&config, path).unwrap();
            assert_eq!(fs::read_to_string(marker).unwrap(), original);
        }
        assert_eq!(
            fs::read_to_string(record).unwrap(),
            format!("{}\n{}", default.display(), portable.display())
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn registered_windows_paths_match_without_touching_the_drive() {
        for (saved, selected) in [
            (r"E:\Mänga", "e:/MÄNGA/"),
            (r"\\?\E:\Books", r"e:\.\Books"),
            (r"\\?\UNC\Server\Share\Books", r"\\server\share\Books"),
            (r"E:\Books", r"E:\temp\..\Books. "),
        ] {
            assert_eq!(
                registration_key(Path::new(saved)),
                registration_key(Path::new(selected))
            );
        }
    }
}
