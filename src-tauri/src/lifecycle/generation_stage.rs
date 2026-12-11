//! Staging for the current one-leaf Windows package. The lifecycle coordinator
//! holds maintenance admission and commits the install- and operation-bound
//! intents and identities before calling across each filesystem boundary.

use super::{paths, windows, APP};
use std::fs::File;
use std::io::{self, Read, Seek, Write};

pub const STORE: &str = "generations";

pub struct Manifest<'a> {
    pub id: &'a str,
    pub app_sha256: &'a str,
    pub app_size: u64,
}

fn lower_hex(value: &str, length: usize) -> bool {
    value.len() == length
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || matches!(byte, b'a'..=b'f'))
}

fn rejected(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, message)
}

/// The coordinator opens the generation relative to the pinned install root
/// and verified store. The catalog binds that full chain and supplies the
/// generation directory identity, manifest and staging nonce.
pub struct Stage<'a> {
    directory: &'a paths::Directory,
    manifest: Manifest<'a>,
    draft: String,
}

impl<'a> Stage<'a> {
    pub fn new(
        directory: &'a paths::Directory,
        directory_identity: &str,
        manifest: Manifest<'a>,
        nonce: &str,
    ) -> io::Result<Self> {
        if !lower_hex(manifest.id, 64)
            || !lower_hex(manifest.app_sha256, 64)
            || !lower_hex(nonce, 32)
            || !(1..=windows::MAX_PACKAGE_FILE).contains(&manifest.app_size)
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "The application manifest or stage nonce is invalid.",
            ));
        }
        if directory.identity()? != directory_identity
            || directory.path().file_name().and_then(|name| name.to_str()) != Some(manifest.id)
            || directory
                .path()
                .parent()
                .and_then(|path| path.file_name())
                .and_then(|name| name.to_str())
                != Some(STORE)
        {
            return Err(rejected(
                "The generation directory does not match the stage.",
            ));
        }
        Ok(Self {
            directory,
            manifest,
            draft: format!(".stage-{nonce}.pending"),
        })
    }

    pub fn binding(&self) -> io::Result<String> {
        Ok(format!(
            "Yomikura/P1/stage/v1|{}|{}|{}|{}|{}",
            self.manifest.id,
            self.manifest.app_sha256,
            self.manifest.app_size,
            self.directory.identity()?,
            self.draft
        ))
    }

    pub(super) fn directory_binding(&self) -> (&str, &paths::Directory) {
        (self.manifest.id, self.directory)
    }

    fn check_space(&self, available: u64) -> io::Result<()> {
        if available < self.manifest.app_size {
            return Err(io::Error::new(
                io::ErrorKind::StorageFull,
                "There is not enough space to stage the application.",
            ));
        }
        Ok(())
    }

    /// Call after committing the creation intent. Commit the returned object
    /// identity before copying. A crash before that checkpoint leaves an
    /// unknown object. An exclusive create never claims such a collision.
    pub fn create_draft(&self) -> io::Result<String> {
        self.create_draft_with_space(self.directory.free_bytes()?)
    }

    fn create_draft_with_space(&self, available: u64) -> io::Result<String> {
        self.check_space(available)?;
        if !self.directory.is_empty()? {
            return Err(rejected("The generation directory is already occupied."));
        }
        let file = self.directory.create_file(&self.draft)?;
        let identity = paths::file_identity(&file)?;
        file.sync_all()?;
        Ok(identity)
    }

    /// Prepare or restage only the catalog-bound draft, using the identical
    /// package app. A partial file can reach this step again after interruption.
    /// Commit the verified-stage checkpoint only after this returns.
    pub fn prepare(&self, source: &paths::Directory, identity: &str) -> io::Result<()> {
        let mut input = source.open_file(APP)?;
        self.verify_bytes(&mut input)?;
        self.check_space(self.directory.free_bytes()?)?;
        self.verify_only_entry(&self.draft)?;
        input.rewind()?;
        let mut output = self.directory.rewrite_file_if(&self.draft, |file| {
            Ok(paths::file_identity(file)? == identity)
        })?;
        io::copy(&mut input.take(self.manifest.app_size), &mut output)?;
        output.flush()?;
        output.sync_all()?;
        drop(output);

        let mut draft = self.directory.open_file(&self.draft)?;
        self.verify_file(&mut draft, &self.draft, identity)
    }

    /// Reconcile a complete bound draft after interruption. Flush under the
    /// pinned handle before recording verification.
    pub fn verify_draft(&self, identity: &str) -> io::Result<()> {
        let mut file = self.directory.open_file_for_write(&self.draft)?;
        self.verify_file(&mut file, &self.draft, identity)?;
        file.sync_all()
    }

    /// Publish after the coordinator commits the verified-stage checkpoint and
    /// publication intent. Replay requires only that evidence. Reopen the final
    /// name after rename and even when a previous attempt already moved it.
    pub fn replay_publication(&self, identity: &str) -> io::Result<File> {
        match self.directory.open_file(APP) {
            Ok(mut file) => {
                self.verify_file(&mut file, APP, identity)?;
                return Ok(file);
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => (),
            Err(error) => return Err(error),
        }
        if !self.directory.rename_file_if(&self.draft, APP, |file| {
            self.verify_file(file, &self.draft, identity)?;
            Ok(true)
        })? {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                "The verified stage is unavailable.",
            ));
        }
        self.open_published(identity)
    }

    /// Return a pinned executable only after checking the recorded identity and
    /// current bytes. This does not establish launch admission or selection.
    pub fn open_published(&self, identity: &str) -> io::Result<File> {
        let mut file = self.directory.open_file(APP)?;
        self.verify_file(&mut file, APP, identity)?;
        Ok(file)
    }

    fn verify_file(&self, file: &mut File, name: &str, identity: &str) -> io::Result<()> {
        if paths::file_identity(file)? != identity {
            return Err(rejected("The application file identity changed."));
        }
        self.verify_bytes(file)?;
        self.verify_only_entry(name)
    }

    fn verify_bytes(&self, file: &mut File) -> io::Result<()> {
        if file.metadata()?.len() != self.manifest.app_size
            || windows::sha256(file)? != self.manifest.app_sha256
        {
            return Err(rejected("The application bytes do not match the manifest."));
        }
        Ok(())
    }

    fn verify_only_entry(&self, name: &str) -> io::Result<()> {
        if !self.directory.contains_only(name)? {
            return Err(rejected("The generation contains unexpected entries."));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{Catalog, OperationKind};
    use crate::generation_directories::{open_generation_directory, Mode};
    use crate::generation_journal::stage_generation;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    const MANIFEST: &str = "1111111111111111111111111111111111111111111111111111111111111111";
    const NONCE: &str = "23232323232323232323232323232323";
    const PACKAGE: &[u8] = b"packaged application";
    const PACKAGE_HASH: &str = "2a44492529a8d32bf933bc475cd661e464b3c787a1c889e78c34cde9e8b49c29";
    const UNKNOWN: &str = "unknown.dll";
    const RETAINED: &str = ".retained-fixture";
    const JOURNAL: &str = "catalog-fixture";

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> io::Result<Self> {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let root = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join(format!(
                    "yomikura-generation-stage-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
            fs::create_dir(&root)?;
            Ok(Self(root))
        }

        fn setup(&self) -> io::Result<(paths::Directory, paths::Directory)> {
            let root = paths::Directory::open(&self.0)?;
            root.create_file(APP)?.write_all(PACKAGE)?;
            let store = root.create_child(STORE)?;
            let generation = store.create_child(MANIFEST)?;
            Ok((root, generation))
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let store = self.0.join(STORE);
            let generation = store.join(MANIFEST);
            for name in [APP, UNKNOWN, RETAINED, &format!(".stage-{NONCE}.pending")] {
                let _ = fs::remove_file(generation.join(name));
            }
            let _ = fs::remove_dir(generation);
            let _ = fs::remove_dir(store);
            let journal = self.0.join(JOURNAL);
            for name in [
                "catalog.sqlite3",
                "catalog.sqlite3-journal",
                "maintenance.lock",
            ] {
                let _ = fs::remove_file(journal.join(name));
            }
            let _ = fs::remove_dir(journal);
            let _ = fs::remove_file(self.0.join(APP));
            let _ = fs::remove_dir(&self.0);
        }
    }

    fn new_stage<'a>(directory: &'a paths::Directory, identity: &str) -> io::Result<Stage<'a>> {
        Stage::new(
            directory,
            identity,
            Manifest {
                id: MANIFEST,
                app_sha256: PACKAGE_HASH,
                app_size: PACKAGE.len() as u64,
            },
            NONCE,
        )
    }

    #[test]
    fn a_verified_stage_replays_before_and_after_publication_without_package_source(
    ) -> io::Result<()> {
        let fixture = Fixture::new()?;
        let (root, generation) = fixture.setup()?;
        let generation_identity = generation.identity()?;
        let stage = new_stage(&generation, &generation_identity)?;
        let draft_identity = stage.create_draft()?;
        stage.prepare(&root, &draft_identity)?;
        assert!(stage.open_published(&draft_identity).is_err());
        drop(generation);
        fs::remove_file(root.path().join(APP))?;

        let generation = root.open_child(STORE)?.open_child(MANIFEST)?;
        let stage = new_stage(&generation, &generation_identity)?;
        let published = stage.replay_publication(&draft_identity)?;
        assert_eq!(paths::file_identity(&published)?, draft_identity);
        assert!(!generation.path().join(&stage.draft).exists());
        drop(published);
        drop(generation);

        let generation = root.open_child(STORE)?.open_child(MANIFEST)?;
        let stage = new_stage(&generation, &generation_identity)?;
        let published = stage.replay_publication(&draft_identity)?;
        assert_eq!(paths::file_identity(&published)?, draft_identity);
        let final_path = generation.path().join(APP);
        assert_eq!(fs::read(&final_path)?, PACKAGE);
        drop(published);
        let altered = vec![b'x'; PACKAGE.len()];
        fs::write(&final_path, &altered)?;
        assert!(stage.open_published(&draft_identity).is_err());
        assert!(stage.replay_publication(&draft_identity).is_err());
        assert_eq!(fs::read(&final_path)?, altered);
        Ok(())
    }

    #[test]
    fn a_partial_draft_requires_the_identical_source_and_recorded_object() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let (root, generation) = fixture.setup()?;
        let stage = new_stage(&generation, &generation.identity()?)?;
        let identity = stage.create_draft()?;
        let draft = generation.path().join(&stage.draft);
        fs::write(&draft, &PACKAGE[..3])?;
        assert!(stage.verify_draft(&identity).is_err());
        assert!(stage.replay_publication(&identity).is_err());
        assert!(stage.create_draft().is_err());
        assert!(stage.prepare(&root, "different object").is_err());
        fs::write(root.path().join(APP), vec![b'x'; PACKAGE.len()])?;
        assert!(stage.prepare(&root, &identity).is_err());
        assert_eq!(fs::read(&draft)?, &PACKAGE[..3]);
        assert!(!generation.path().join(APP).exists());

        fs::write(root.path().join(APP), PACKAGE)?;
        stage.prepare(&root, &identity)?;
        stage.verify_draft(&identity)?;
        stage.replay_publication(&identity)?;
        assert_eq!(fs::read(generation.path().join(APP))?, PACKAGE);
        Ok(())
    }

    #[test]
    fn publication_refuses_an_unrelated_same_bytes_destination() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let (root, generation) = fixture.setup()?;
        let stage = new_stage(&generation, &generation.identity()?)?;
        let draft_identity = stage.create_draft()?;
        stage.prepare(&root, &draft_identity)?;
        let collision = generation.create_file(APP)?;
        (&collision).write_all(PACKAGE)?;
        let collision_identity = paths::file_identity(&collision)?;
        drop(collision);

        assert!(stage.replay_publication(&draft_identity).is_err());
        let collision = generation.open_file(APP)?;
        assert_eq!(paths::file_identity(&collision)?, collision_identity);
        assert_eq!(fs::read(generation.path().join(APP))?, PACKAGE);
        assert_eq!(
            paths::file_identity(&generation.open_file(&stage.draft)?)?,
            draft_identity
        );
        Ok(())
    }

    #[test]
    fn publication_leaves_unexpected_entries_and_same_byte_substitutions_alone() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let (root, generation) = fixture.setup()?;
        let stage = new_stage(&generation, &generation.identity()?)?;
        let identity = stage.create_draft()?;
        stage.prepare(&root, &identity)?;
        generation.create_file(UNKNOWN)?.write_all(b"retained")?;
        assert!(stage.replay_publication(&identity).is_err());
        assert_eq!(fs::read(generation.path().join(UNKNOWN))?, b"retained");
        fs::remove_file(generation.path().join(UNKNOWN))?;

        let draft = generation.path().join(&stage.draft);
        let retained = generation.path().join(RETAINED);
        fs::rename(&draft, &retained)?;
        fs::write(&draft, PACKAGE)?;
        assert!(stage.replay_publication(&identity).is_err());
        assert_eq!(fs::read(&draft)?, PACKAGE);
        assert_eq!(fs::read(&retained)?, PACKAGE);
        assert!(!generation.path().join(APP).exists());
        Ok(())
    }

    #[test]
    fn store_child_creation_is_exclusive_and_stage_is_bound_to_the_directory() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let (root, generation) = fixture.setup()?;
        let store = root.open_child(STORE)?;
        assert_eq!(
            store.create_child(MANIFEST).err().unwrap().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert!(store.open_child("..").is_err());
        assert!(new_stage(&generation, &store.identity()?).is_err());
        Ok(())
    }

    #[test]
    fn low_space_refuses_before_creating_a_draft() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let (_, generation) = fixture.setup()?;
        let stage = new_stage(&generation, &generation.identity()?)?;
        assert_eq!(
            stage
                .create_draft_with_space(PACKAGE.len() as u64 - 1)
                .unwrap_err()
                .kind(),
            io::ErrorKind::StorageFull
        );
        assert!(generation.is_empty()?);
        stage.create_draft_with_space(PACKAGE.len() as u64)?;
        Ok(())
    }

    #[test]
    fn journal_reopens_the_bound_generation_and_refuses_a_substituted_nonce() -> crate::Result<()> {
        let fixture = Fixture::new()?;
        let root = paths::Directory::open(&fixture.0)?;
        root.create_file(APP)?.write_all(PACKAGE)?;
        let journal = root.create_child(JOURNAL)?;
        let catalog = Catalog::open(journal.path())?;
        let operation = crate::begin(
            &catalog,
            OperationKind::Install,
            root.path().to_str().unwrap(),
            &[("root", &root.identity()?)],
        )?;
        let generation =
            open_generation_directory(&catalog, &operation, &root, MANIFEST, Mode::Setup)?;
        let generation_identity = generation.identity()?;
        let stage = new_stage(&generation, &generation_identity)?;
        let identity = paths::file_identity(&stage_generation(
            &catalog,
            &operation,
            &stage,
            Some(&root),
        )?)?;
        let draft = generation.path().join(&stage.draft);
        let final_path = generation.path().join(APP);
        drop(generation);
        drop(catalog);
        fs::remove_file(root.path().join(APP))?;
        fs::rename(&final_path, &draft)?;

        let catalog = Catalog::open_existing(journal.path())?;
        let pending = catalog.pending()?;
        assert_eq!(pending.as_slice(), &[operation]);
        let operation = &pending[0];
        let generation =
            open_generation_directory(&catalog, operation, &root, MANIFEST, Mode::Recovery)?;
        let stage = new_stage(&generation, &generation_identity)?;
        let published = stage_generation(&catalog, operation, &stage, None)?;
        assert_eq!(paths::file_identity(&published)?, identity);
        assert!(!draft.exists());
        let substituted = Stage::new(
            &generation,
            &generation_identity,
            Manifest {
                id: MANIFEST,
                app_sha256: PACKAGE_HASH,
                app_size: PACKAGE.len() as u64,
            },
            "34343434343434343434343434343434",
        )?;
        assert!(stage_generation(&catalog, operation, &substituted, None).is_err());
        assert_eq!(fs::read(generation.path().join(APP))?, PACKAGE);
        Ok(())
    }
}
