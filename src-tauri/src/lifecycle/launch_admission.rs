//! Cross-session launch admission is separate from the short catalog lease.
//! The coordinator must verify the installed lock receipt before acquisition.

use super::{paths, windows, APP};
use std::{fs::File, io};

const LOCK: &str = "launch-admission.lock";

pub struct Admission<'a> {
    _directory: &'a paths::Directory,
    file: File,
}

impl<'a> Admission<'a> {
    /// Use once, after recording creation intent. An existing name remains
    /// unknown until its identity has been authenticated from the journal.
    pub fn create(directory: &'a paths::Directory) -> io::Result<Self> {
        let file = directory.lock_file(LOCK, true)?;
        file.sync_all()?;
        Ok(Self {
            _directory: directory,
            file,
        })
    }

    pub fn acquire(directory: &'a paths::Directory, expected: &str) -> io::Result<Self> {
        let admission = Self {
            _directory: directory,
            file: directory.lock_file(LOCK, false)?,
        };
        if admission.identity()? != expected || admission.file.metadata()?.len() != 0 {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "The launch admission object changed.",
            ));
        }
        Ok(admission)
    }

    pub fn identity(&self) -> io::Result<String> {
        paths::file_identity(&self.file)
    }
}

pub struct FlatLaunchExclusion<'a> {
    _directory: &'a paths::Directory,
    kind: FlatImage,
    image: File,
}

#[derive(Clone, Copy)]
pub enum FlatImage {
    Application,
    LegacyUninstaller,
}

impl FlatImage {
    fn leaves(self) -> (&'static str, &'static str) {
        match self {
            Self::Application => (APP, ".p1-flat"),
            Self::LegacyUninstaller => (
                super::legacy_bridge::LEGACY_UNINSTALLER,
                ".p1-legacy-uninstall",
            ),
        }
    }

    pub(super) fn retained_leaf(self, nonce: &str) -> io::Result<String> {
        if nonce.len() != 32
            || !nonce
                .bytes()
                .all(|ch| ch.is_ascii_digit() || (b'a'..=b'f').contains(&ch))
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Invalid flat bridge nonce.",
            ));
        }
        let (_, prefix) = self.leaves();
        Ok(format!("{prefix}-{nonce}.retained"))
    }
}

impl<'a> FlatLaunchExclusion<'a> {
    /// Retain the returned fence during the legacy cutover. This checks the
    /// flat application only. The bridge must separately prove Java is idle.
    pub fn acquire(
        directory: &'a paths::Directory,
        kind: FlatImage,
        expected_file: &str,
        expected_sha: &str,
    ) -> io::Result<Self> {
        let (name, _) = kind.leaves();
        let executable = directory.volume_path()?.join(name);
        windows::require_app_closed(&executable).map_err(|e| {
            io::Error::other(format!("Could not establish {name} image idleness: {e}"))
        })?;
        let mut image = directory.exclude_image_open(name).map_err(|e| {
            io::Error::other(format!("Could not exclude a new {name} image open: {e}"))
        })?;
        if paths::file_identity(&image)? != expected_file
            || windows::sha256(&mut image)? != expected_sha
        {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "The flat application image changed.",
            ));
        }
        windows::require_app_closed_while_pinned(&executable).map_err(|e| {
            io::Error::other(format!("Could not verify held {name} image idleness: {e}"))
        })?;
        Ok(Self {
            _directory: directory,
            kind,
            image,
        })
    }

    /// Call only after the installed recovery path and archive intent are
    /// durable. This preserves the original object instead of reopening it by
    /// path between exclusion and rename.
    pub fn retain_flat_image(self, nonce: &str) -> io::Result<String> {
        let leaf = self.kind.retained_leaf(nonce)?;
        self.rename_to_retained(nonce)?;
        Ok(leaf)
    }

    pub(super) fn rename_to_retained(&self, nonce: &str) -> io::Result<()> {
        paths::Directory::rename_verified_open_file(&self.image, &self.kind.retained_leaf(nonce)?)
    }

    /// A retained executable can still be launched by its exact path even
    /// without an .exe extension. Reacquire its image fence on each retry.
    pub(super) fn pin_retained(
        directory: &'a paths::Directory,
        kind: FlatImage,
        nonce: &str,
        receipt: &str,
    ) -> io::Result<Self> {
        let leaf = kind.retained_leaf(nonce)?;
        let path = directory.volume_path()?.join(&leaf);
        windows::require_app_closed(&path).map_err(|e| {
            io::Error::other(format!("Could not establish retained image idleness: {e}"))
        })?;
        let mut image = directory
            .exclude_image_open(&leaf)
            .map_err(|e| io::Error::other(format!("Could not pin the retained image: {e}")))?;
        if !super::matches_file(&mut image, receipt).map_err(io::Error::other)? {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "The retained image changed.",
            ));
        }
        windows::require_app_closed_while_pinned(&path).map_err(|e| {
            io::Error::other(format!(
                "Could not verify held retained image idleness: {e}"
            ))
        })?;
        Ok(Self {
            _directory: directory,
            kind,
            image,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        path::PathBuf,
        process::Command,
        time::{SystemTime, UNIX_EPOCH},
    };

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> io::Result<Self> {
            let base = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .ok_or_else(|| io::Error::other("Set the disposable fixture directory."))?;
            let tick = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = base.join(format!("launch-admission-{}-{tick}", std::process::id()));
            fs::create_dir(&path)?;
            Ok(Self(path))
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_file(self.0.join(LOCK));
            let _ = fs::remove_file(self.0.join(APP));
            let _ = fs::remove_file(self.0.join(super::super::legacy_bridge::LEGACY_UNINSTALLER));
            let _ = fs::remove_file(
                self.0
                    .join(".p1-flat-00000000000000000000000000000000.retained"),
            );
            let _ = fs::remove_file(
                self.0
                    .join(".p1-legacy-uninstall-00000000000000000000000000000000.retained"),
            );
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn admission_is_exclusive_and_reopens_only_the_recorded_object() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let directory = paths::Directory::open(&fixture.0)?;
        assert!(Admission::acquire(&directory, "missing").is_err());
        assert!(!fixture.0.join(LOCK).exists());
        let admission = Admission::create(&directory)?;
        let identity = admission.identity()?;
        assert!(Admission::acquire(&directory, &identity).is_err());
        assert!(Admission::create(&directory).is_err());
        drop(admission);
        drop(Admission::acquire(&directory, &identity)?);
        fs::write(fixture.0.join(LOCK), b"foreign bytes")?;
        assert!(Admission::acquire(&directory, &identity).is_err());
        assert_eq!(fs::read(fixture.0.join(LOCK))?, b"foreign bytes");
        Ok(())
    }

    #[test]
    fn pinned_flat_image_excludes_a_new_process_until_release() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let target = fixture.0.join(APP);
        fs::copy(std::env::current_exe()?, &target)?;
        let directory = paths::Directory::open(&fixture.0)?;
        let mut image = directory.open_file(APP)?;
        let identity = paths::file_identity(&image)?;
        let digest = windows::sha256(&mut image)?;
        drop(image);

        let fence =
            FlatLaunchExclusion::acquire(&directory, FlatImage::Application, &identity, &digest)?;
        assert!(Command::new(&target).arg("--list").output().is_err());
        drop(fence);
        assert!(Command::new(&target)
            .arg("--list")
            .output()?
            .status
            .success());
        Ok(())
    }

    #[test]
    fn retaining_flat_image_keeps_the_original_object_and_refuses_a_collision() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let source = fixture.0.join(APP);
        let nonce = "0".repeat(32);
        let destination = fixture.0.join(format!(".p1-flat-{nonce}.retained"));
        fs::copy(std::env::current_exe()?, &source)?;
        let directory = paths::Directory::open(&fixture.0)?;
        let mut image = directory.open_file(APP)?;
        let identity = paths::file_identity(&image)?;
        let digest = windows::sha256(&mut image)?;
        drop(image);

        fs::write(&destination, b"unrelated fixture")?;
        let held =
            FlatLaunchExclusion::acquire(&directory, FlatImage::Application, &identity, &digest)?;
        assert!(held.retain_flat_image(&nonce).is_err());
        assert_eq!(fs::read(&destination)?, b"unrelated fixture");
        assert!(source.exists());
        fs::remove_file(&destination)?;

        let held =
            FlatLaunchExclusion::acquire(&directory, FlatImage::Application, &identity, &digest)?;
        let leaf = held.retain_flat_image(&nonce)?;
        let mut retired = directory.open_file(&leaf)?;
        assert!(!source.exists());
        assert_eq!(paths::file_identity(&retired)?, identity);
        assert_eq!(windows::sha256(&mut retired)?, digest);
        Ok(())
    }

    #[test]
    fn a_verified_legacy_uninstaller_can_be_retained_without_invoking_it() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let (source, _) = FlatImage::LegacyUninstaller.leaves();
        let target = fixture.0.join(source);
        fs::copy(std::env::current_exe()?, &target)?;
        let directory = paths::Directory::open(&fixture.0)?;
        let mut image = directory.open_file(source)?;
        let identity = paths::file_identity(&image)?;
        let digest = windows::sha256(&mut image)?;
        drop(image);
        let held = FlatLaunchExclusion::acquire(
            &directory,
            FlatImage::LegacyUninstaller,
            &identity,
            &digest,
        )?;
        assert!(Command::new(&target).arg("--list").output().is_err());
        let retained = held.retain_flat_image(&"0".repeat(32))?;
        assert!(!target.exists());
        assert_eq!(
            paths::file_identity(&directory.open_file(&retained)?)?,
            identity
        );
        Ok(())
    }
}
