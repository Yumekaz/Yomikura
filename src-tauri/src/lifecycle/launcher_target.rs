//! Verify the catalog-selected Windows image before the launcher creates a
//! process. The caller owns admission, selection, and process creation.

use super::{
    blocked,
    catalog::{Catalog, GenerationSelection},
    generation_journal::GenerationReceipt,
    generation_stage::STORE,
    paths, windows, Result, APP,
};
use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io;
use std::path::{Component, Path, PathBuf, Prefix};

pub struct LaunchTarget {
    install: paths::Directory,
    _working: paths::Directory,
    working_path: PathBuf,
    executable: PathBuf,
    _image: File,
}

impl LaunchTarget {
    /// Resolve an admitted catalog manifest and keep all path components and
    /// the verified image pinned through process creation.
    pub fn open(db: &Catalog, install_path: &Path, admitted: &GenerationSelection) -> Result<Self> {
        let install = paths::Directory::open(install_path)?;
        let target = install
            .path()
            .to_str()
            .ok_or_else(|| blocked("The installation directory has an invalid path."))?;
        let installation = install.identity()?;
        if !db.pending()?.is_empty()
            || db.generation_selection(&installation)?.as_ref() != Some(admitted)
            || !(admitted.launch_state == "healthy"
                || (admitted.launch_state == "pending" && admitted.launch_nonce.is_some()))
        {
            return Err(blocked(
                "The selected application generation is not admitted to launch.",
            ));
        }
        let receipt = db.generation_receipt(&installation, &admitted.active, target)?;
        Self::verify(install, &admitted.active, &receipt)
    }

    fn verify(
        install: paths::Directory,
        manifest: &str,
        receipt: &GenerationReceipt,
    ) -> Result<Self> {
        if install.identity()? != receipt.install_object {
            return Err(blocked("The installed directory object has changed."));
        }
        let store = install.open_child(STORE)?;
        if store.identity()? != receipt.store_object {
            return Err(blocked("The generation store object has changed."));
        }
        let working = store.open_child(manifest)?;
        if working.identity()? != receipt.directory_object {
            return Err(blocked(
                "The selected generation directory object has changed.",
            ));
        }
        let mut image = working.open_file(APP)?;
        if paths::file_identity(&image)? != receipt.app_object
            || !(1..=windows::MAX_PACKAGE_FILE).contains(&receipt.app_size)
            || image.metadata()?.len() != receipt.app_size
            || windows::sha256(&mut image)? != receipt.app_sha256
        {
            return Err(blocked("The selected generation executable has changed."));
        }
        if !working.contains_only(APP)? {
            return Err(blocked(
                "The selected generation contains unexpected entries.",
            ));
        }
        let working_path = working.volume_path()?;
        Ok(Self {
            install,
            executable: working_path.join(APP),
            working_path,
            _working: working,
            _image: image,
        })
    }

    pub fn executable(&self) -> &Path {
        &self.executable
    }

    pub fn working_directory(&self) -> &Path {
        &self.working_path
    }

    pub fn install_root(&self) -> &Path {
        self.install.path()
    }
}

fn lower_hex(value: &str, length: usize) -> bool {
    value.len() == length
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || matches!(byte, b'a'..=b'f'))
}

fn is_backup_argument(value: &str) -> bool {
    let path = Path::new(value);
    path.is_absolute()
        && path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("tachibk"))
        && !matches!(
            path.components().next(),
            Some(Component::Prefix(prefix))
                if matches!(prefix.kind(), Prefix::DeviceNS(_) | Prefix::Verbatim(_))
        )
}

fn unsupported_argument() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        "The Windows launch arguments do not identify one supported destination.",
    )
}

/// Allow the shell routes recognized by desktop_launch::Destination::from_arg.
/// A shell invocation has zero or one argument after argv[0]. Return a valid
/// argument unchanged for literal forwarding. Backup contents and URI meaning
/// are still handled by the desktop app.
pub fn shell_argument(args: &[OsString]) -> io::Result<Option<&OsStr>> {
    let arg = match args {
        [] => return Ok(None),
        [arg] => arg,
        _ => return Err(unsupported_argument()),
    };
    let value = arg.to_str().ok_or_else(unsupported_argument)?;
    let accepted = match value {
        "--open=library" | "--open=updates" | "--open=history" | "--open=discover"
        | "--open=extensions" | "--open=downloads" => true,
        value => {
            if let Some(token) = value.strip_prefix("--open-book=") {
                lower_hex(token, 32)
            } else if let Some(path) = value.strip_prefix("--open-backup=") {
                is_backup_argument(path)
            } else {
                value.len() <= 8192
                    && value
                        .get(..9)
                        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("yomikura:"))
            }
        }
    };
    if !accepted || value.contains('\0') {
        return Err(unsupported_argument());
    }
    Ok(Some(arg))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        begin,
        catalog::OperationKind,
        generation_directories::{open_generation_directory, Mode},
        generation_journal::stage_generation,
        generation_stage::{Manifest, Stage},
    };
    use std::fs;
    use std::io::Write;
    use std::os::windows::ffi::OsStringExt;
    use std::sync::atomic::{AtomicU32, Ordering};

    const MANIFEST: &str = "abababababababababababababababababababababababababababababababab";
    const IMAGE: &[u8] = b"catalog-owned image fixture";
    const UNEXPECTED_ENTRY: &str = "unexpected.dll";
    const DISPLACED_IMAGE: &str = "original-image-fixture";
    const DISPLACED_STORE: &str = "original-store-fixture";
    const SOURCE: &str = "package-fixture";
    const JOURNAL: &str = "catalog-fixture";

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> io::Result<Self> {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let path = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join(format!(
                    "yomikura-launcher-target-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
            fs::create_dir(&path)?;
            Ok(Self(path))
        }

        fn setup(&self) -> io::Result<GenerationReceipt> {
            let install = paths::Directory::open(&self.0)?;
            let store = install.create_child(STORE)?;
            let generation = store.create_child(MANIFEST)?;
            let mut image = generation.create_file(APP)?;
            image.write_all(IMAGE)?;
            Ok(GenerationReceipt {
                install_object: install.identity()?,
                store_object: store.identity()?,
                directory_object: generation.identity()?,
                app_object: paths::file_identity(&image)?,
                app_sha256: windows::sha256(&mut image)?,
                app_size: IMAGE.len() as u64,
            })
        }

        fn verify(&self, receipt: &GenerationReceipt) -> Result<LaunchTarget> {
            LaunchTarget::verify(paths::Directory::open(&self.0)?, MANIFEST, receipt)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for store in [self.0.join(STORE), self.0.join(DISPLACED_STORE)] {
                let generation = store.join(MANIFEST);
                for name in [APP, UNEXPECTED_ENTRY, DISPLACED_IMAGE] {
                    let _ = fs::remove_file(generation.join(name));
                }
                let _ = fs::remove_dir(generation);
                let _ = fs::remove_dir(store);
            }
            let source = self.0.join(SOURCE);
            let _ = fs::remove_file(source.join(APP));
            let _ = fs::remove_dir(source);
            let journal = self.0.join(JOURNAL);
            for name in [
                "catalog.sqlite3",
                "catalog.sqlite3-journal",
                "maintenance.lock",
            ] {
                let _ = fs::remove_file(journal.join(name));
            }
            let _ = fs::remove_dir(journal);
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn lookup_uses_the_exact_authenticated_catalog_manifest() -> Result<()> {
        let fixture = Fixture::new()?;
        let root = paths::Directory::open(&fixture.0)?;
        let source = root.create_child(SOURCE)?;
        let mut image = source.create_file(APP)?;
        image.write_all(IMAGE)?;
        let sha256 = windows::sha256(&mut image)?;
        drop(image);
        let journal = root.create_child(JOURNAL)?;
        let db = Catalog::open(journal.path())?;
        let installation = root.identity()?;
        let operation = begin(
            &db,
            OperationKind::Install,
            root.path().to_str().unwrap(),
            &[("root", &installation)],
        )?;
        let directory = open_generation_directory(&db, &operation, &root, MANIFEST, Mode::Setup)?;
        let stage = Stage::new(
            &directory,
            &directory.identity()?,
            Manifest {
                id: MANIFEST,
                app_sha256: &sha256,
                app_size: IMAGE.len() as u64,
            },
            "34343434343434343434343434343434",
        )?;
        stage_generation(&db, &operation, &stage, Some(&source))?;
        // This fixture exercises receipt lookup, with synthetic bridge effects.
        for step in [
            "recovery-entry",
            "launcher-registration",
            "quiesced",
            "trial-verified",
        ] {
            db.intent(&operation, step)?;
            db.mark_verified(&operation, step)?;
        }
        db.cutover_generations(&operation, &installation, MANIFEST)?;
        let initial = db.generation_selection(&installation)?.unwrap();
        assert!(LaunchTarget::open(&db, root.path(), &initial).is_err());
        db.intent(&operation, "verified-shell")?;
        db.mark_verified(&operation, "verified-shell")?;
        db.finish(&operation, crate::catalog::Outcome::Complete)?;
        assert!(LaunchTarget::open(&db, root.path(), &initial).is_err());
        db.begin_generation_launch(&installation, &initial, &"c".repeat(64))?;
        drop(db);
        let db = Catalog::open_existing(journal.path())?;
        let selection = db.generation_selection(&installation)?.unwrap();
        let target = LaunchTarget::open(&db, root.path(), &selection)?;
        assert_eq!(target.executable(), directory.volume_path()?.join(APP));
        assert_eq!(fs::read(target.executable())?, IMAGE);
        assert!(LaunchTarget::open(&db, root.path(), &initial).is_err());
        Ok(())
    }

    #[test]
    fn launcher_target_keeps_the_exact_executable_and_directories_pinned() -> Result<()> {
        let fixture = Fixture::new()?;
        let receipt = fixture.setup()?;
        let target = fixture.verify(&receipt)?;
        let generation = fixture.0.join(STORE).join(MANIFEST);
        assert_eq!(target.install_root(), fixture.0);
        let qualified = paths::Directory::open(&generation)?.volume_path()?;
        assert_eq!(target.working_directory(), qualified);
        assert_eq!(target.executable(), qualified.join(APP));
        assert!(fs::write(target.executable(), b"replacement").is_err());
        assert!(fs::remove_file(target.executable()).is_err());
        assert!(fs::rename(fixture.0.join(STORE), fixture.0.join(DISPLACED_STORE)).is_err());
        assert_eq!(fs::read(target.executable())?, IMAGE);
        drop(target);
        fs::rename(fixture.0.join(STORE), fixture.0.join(DISPLACED_STORE))?;
        Ok(())
    }

    #[test]
    fn windows_can_launch_the_pinned_image_using_volume_qualified_paths() -> Result<()> {
        let fixture = Fixture::new()?;
        let mut receipt = fixture.setup()?;
        let generation = fixture.0.join(STORE).join(MANIFEST);
        fs::copy(std::env::current_exe()?, generation.join(APP))?;
        let directory = paths::Directory::open(&generation)?;
        let mut image = directory.open_file(APP)?;
        receipt.app_object = paths::file_identity(&image)?;
        receipt.app_sha256 = windows::sha256(&mut image)?;
        receipt.app_size = image.metadata()?.len();
        drop(image);
        let target = fixture.verify(&receipt)?;
        let child = std::process::Command::new(target.executable())
            .current_dir(target.working_directory())
            .arg("--list")
            .output()?;
        assert!(child.status.success());
        Ok(())
    }

    #[test]
    fn changed_contents_and_a_same_bytes_replacement_are_both_refused() -> Result<()> {
        let fixture = Fixture::new()?;
        let receipt = fixture.setup()?;
        let generation = fixture.0.join(STORE).join(MANIFEST);
        let app = generation.join(APP);
        let changed = vec![b'x'; IMAGE.len()];
        fs::write(&app, &changed)?;
        assert!(fixture.verify(&receipt).is_err());
        assert_eq!(fs::read(&app)?, changed);

        fs::write(&app, IMAGE)?;
        assert!(fixture.verify(&receipt).is_ok());
        let displaced = generation.join(DISPLACED_IMAGE);
        fs::rename(&app, &displaced)?;
        fs::write(&app, IMAGE)?;
        assert!(fixture.verify(&receipt).is_err());
        assert_eq!(fs::read(&app)?, IMAGE);
        assert_eq!(fs::read(&displaced)?, IMAGE);
        Ok(())
    }

    #[test]
    fn a_foreign_sibling_or_store_cannot_supply_a_launch_target() -> Result<()> {
        let fixture = Fixture::new()?;
        let receipt = fixture.setup()?;
        let store = fixture.0.join(STORE);
        let generation = store.join(MANIFEST);
        let sibling = generation.join(UNEXPECTED_ENTRY);
        fs::write(&sibling, b"retain")?;
        assert!(fixture.verify(&receipt).is_err());
        assert_eq!(fs::read(&sibling)?, b"retain");
        fs::remove_file(&sibling)?;

        let displaced = fixture.0.join(DISPLACED_STORE);
        fs::rename(&store, &displaced)?;
        paths::Directory::open(&fixture.0)?.create_child(STORE)?;
        fs::rename(displaced.join(MANIFEST), &generation)?;
        assert!(fixture.verify(&receipt).is_err());
        assert_eq!(fs::read(generation.join(APP))?, IMAGE);
        Ok(())
    }

    #[test]
    fn shell_arguments_keep_existing_routes_and_native_backup_spellings() -> io::Result<()> {
        assert_eq!(shell_argument(&[])?, None);
        for argument in [
            "--open=library",
            "--open=updates",
            "--open=history",
            "--open=discover",
            "--open=extensions",
            "--open=downloads",
            "--open-book=0123456789abcdef0123456789abcdef",
            r"--open-backup=D:\Comics\蔵書 Backup.TACHIBK",
            r"--open-backup=\\server\share\Library.tachibk",
            r"--open-backup=\\?\D:\Archive\Library.tachibk",
            "YOMIKURA://extension-store?url=https%3A%2F%2Fexample.com%2Frepo.json",
        ] {
            assert_eq!(
                shell_argument(&[argument.into()])?,
                Some(OsStr::new(argument))
            );
        }
        Ok(())
    }

    #[test]
    fn shell_arguments_refuse_internal_flags_and_ambiguous_invocations() {
        for argument in [
            "--open=Downloads",
            "--open=library --open=history",
            "--open-book=0123456789ABCDEF0123456789ABCDEF",
            "--open-book=1",
            "--open-backup=relative.tachibk",
            r"--open-backup=D:relative.tachibk",
            r"--open-backup=D:\Library.zip",
            r"--open-backup=\\.\D:\Library.tachibk",
            "--probe",
            "--install",
            "run-uninstaller",
            "web+yomikura://extension-store",
            "yomikura:\0fixture",
        ] {
            assert!(shell_argument(&[argument.into()]).is_err(), "{argument:?}");
        }
        assert!(shell_argument(&["--open=library".into(), "--probe".into()]).is_err());
        assert!(shell_argument(&[OsString::from_wide(&[0xD800])]).is_err());
        let max_len_uri = format!("yomikura:{}", "x".repeat(8192 - "yomikura:".len()));
        assert!(shell_argument(&[max_len_uri.clone().into()]).is_ok());
        assert!(shell_argument(&[format!("{max_len_uri}x").into()]).is_err());
    }
}
