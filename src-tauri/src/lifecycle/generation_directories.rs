//! Bound directory creation for an already admitted package operation.

use super::{
    blocked,
    catalog::{Catalog, Operation, OperationKind},
    generation_journal::{read, save},
    generation_stage::{Stage, STORE},
    paths::Directory,
    required, Result,
};

pub(super) const PLAN: &str = "generation-directory-binding";
pub(super) const ROOT_OBJECT: &str = "generation-root-object";
pub(super) const STORE_OBJECT: &str = "generation-store-object";
pub(super) const GENERATION_OBJECT: &str = "generation-directory-object";

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// The caller authenticated the exact Setup payload for this operation.
    Setup,
    /// Reconcile recorded objects using an existing-only catalog.
    Recovery,
}

/// Open the operation's generation under the exact pinned install object.
/// The coordinator owns maintenance admission and package provenance.
pub fn open_generation_directory(
    db: &Catalog,
    operation: &Operation,
    root: &Directory,
    manifest: &str,
    mode: Mode,
) -> Result<Directory> {
    if !matches!(
        operation.kind,
        OperationKind::Install | OperationKind::Update
    ) || manifest.len() != 64
        || !manifest
            .bytes()
            .all(|byte| byte.is_ascii_digit() || matches!(byte, b'a'..=b'f'))
    {
        return Err(blocked("The generation directory request is invalid."));
    }
    let root_identity = root.identity()?;
    if root.path().to_str() != Some(&operation.target)
        || required(db, operation, "root")? != root_identity
    {
        return Err(blocked(
            "The generation operation belongs to a different installation.",
        ));
    }
    for (key, expected) in [(PLAN, manifest), (ROOT_OBJECT, root_identity.as_str())] {
        match read(db, operation, key)? {
            Some(recorded) if recorded == expected => (),
            None if mode == Mode::Setup => save(db, operation, key, expected)?,
            _ => {
                return Err(blocked(
                    "The generation directories do not match the pending operation.",
                ));
            }
        }
    }
    let directories = OperationDirectories {
        db,
        operation,
        mode,
    };
    let inherited_store = if mode == Mode::Setup {
        directories.predecessor_store(&root_identity)?
    } else {
        None
    };
    let store = directories.child(root, STORE, STORE_OBJECT, inherited_store.as_deref())?;
    directories.child(&store, manifest, GENERATION_OBJECT, None)
}

/// Revalidate the pinned topology and committed directory ownership before any
/// draft-file effect. A stage assembled from another tree has no authority.
pub(super) fn require_stage_directory(
    db: &Catalog,
    operation: &Operation,
    stage: &Stage<'_>,
) -> Result<()> {
    let (manifest, directory) = stage.directory_binding();
    let root_path = directory
        .path()
        .parent()
        .and_then(|store| store.parent())
        .and_then(|root| root.to_str());
    if root_path != Some(&operation.target)
        || required(db, operation, "root")? != directory.ancestor_identity(2)?
        || read(db, operation, PLAN)?.as_deref() != Some(manifest)
    {
        return Err(blocked(
            "The stage does not match the recorded installation.",
        ));
    }
    for (key, distance) in [(ROOT_OBJECT, 2), (STORE_OBJECT, 1), (GENERATION_OBJECT, 0)] {
        if read(db, operation, key)?.as_deref() != Some(&directory.ancestor_identity(distance)?) {
            return Err(blocked(
                "The stage does not match the recorded directories.",
            ));
        }
    }
    if db.step_pending(operation, STORE_OBJECT)? || db.step_pending(operation, GENERATION_OBJECT)? {
        return Err(blocked("The generation directories are not yet verified."));
    }
    Ok(())
}

struct OperationDirectories<'a> {
    db: &'a Catalog,
    operation: &'a Operation,
    mode: Mode,
}

impl OperationDirectories<'_> {
    fn predecessor_store(&self, root_identity: &str) -> Result<Option<String>> {
        let Some(prior) = self.db.latest_complete_install(&self.operation.target)? else {
            return Ok(None);
        };
        let identity = read(self.db, &prior, STORE_OBJECT)?;
        if identity.is_some()
            && (required(self.db, &prior, "root")? != root_identity
                || read(self.db, &prior, ROOT_OBJECT)?.as_deref() != Some(root_identity))
        {
            return Err(blocked(
                "The recorded generation store belongs to a different installation.",
            ));
        }
        Ok(identity)
    }

    fn child(
        &self,
        parent: &Directory,
        name: &str,
        key: &str,
        predecessor_identity: Option<&str>,
    ) -> Result<Directory> {
        let directory = if let Some(recorded) = read(self.db, self.operation, key)? {
            let directory = parent.open_child(name)?;
            if directory.identity()? != recorded {
                return Err(blocked("A generation directory object has changed."));
            }
            directory
        } else {
            if self.mode != Mode::Setup || !self.db.intent(self.operation, key)? {
                return Err(blocked("A generation directory has no recorded ownership."));
            }
            let directory = if let Some(expected) = predecessor_identity {
                let directory = parent.open_child(name)?;
                if directory.identity()? != expected {
                    return Err(blocked("The recorded generation store object has changed."));
                }
                directory
            } else {
                // Retry is safe only when the exact name is still unused.
                // A collision after an uncheckpointed mkdir remains unknown.
                parent.create_child(name)?
            };
            save(self.db, self.operation, key, &directory.identity()?)?;
            directory
        };
        self.db.mark_verified(self.operation, key)?;
        Ok(directory)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{begin, catalog::Outcome, generation_stage::Manifest};
    use std::fs;
    use std::io::{self, Write};
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    const MANIFEST: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const NEXT_MANIFEST: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const DISPLACED: &str = "displaced-store-fixture";
    const SENTINEL: &str = "sentinel";

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> io::Result<Self> {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let path = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join(format!(
                    "yomikura-generation-directories-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
            fs::create_dir(&path)?;
            Ok(Self(path))
        }

        fn directories(&self) -> io::Result<(Directory, Directory)> {
            let root = Directory::open(&self.0)?;
            Ok((root.create_child("install")?, root.create_child("journal")?))
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let install = self.0.join("install");
            for store in [install.join(STORE), install.join(DISPLACED)] {
                let _ = fs::remove_file(store.join(SENTINEL));
                for manifest in [MANIFEST, NEXT_MANIFEST] {
                    let generation = store.join(manifest);
                    let _ = fs::remove_file(generation.join(SENTINEL));
                    let _ = fs::remove_dir(generation);
                }
                let _ = fs::remove_dir(store);
            }
            let _ = fs::remove_dir(install);
            let journal = self.0.join("journal");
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

    fn operation(db: &Catalog, root: &Directory, kind: OperationKind) -> Result<Operation> {
        begin(
            db,
            kind,
            root.path().to_str().unwrap(),
            &[("root", &root.identity()?)],
        )
    }

    #[test]
    fn setup_retries_before_creation_and_update_reuses_a_receipted_store() -> Result<()> {
        let fixture = Fixture::new()?;
        let (root, journal) = fixture.directories()?;
        let db = Catalog::open(journal.path())?;
        let install = operation(&db, &root, OperationKind::Install)?;
        save(&db, &install, PLAN, MANIFEST)?;
        save(&db, &install, ROOT_OBJECT, &root.identity()?)?;
        assert!(db.intent(&install, STORE_OBJECT)?);
        assert!(open_generation_directory(&db, &install, &root, MANIFEST, Mode::Recovery).is_err());
        assert!(!root.path().join(STORE).exists());
        let first = open_generation_directory(&db, &install, &root, MANIFEST, Mode::Setup)?;
        let first_id = first.identity()?;
        let store_id = first.ancestor_identity(1)?;
        drop(first);
        drop(db);

        let db = Catalog::open_existing(journal.path())?;
        let first = open_generation_directory(&db, &install, &root, MANIFEST, Mode::Recovery)?;
        assert_eq!(first.identity()?, first_id);
        db.finish(&install, Outcome::Complete)?;

        let update = operation(&db, &root, OperationKind::Update)?;
        let next = open_generation_directory(&db, &update, &root, NEXT_MANIFEST, Mode::Setup)?;
        assert_eq!(next.ancestor_identity(1)?, store_id);
        assert_eq!(
            root.open_child(STORE)?.open_child(MANIFEST)?.identity()?,
            first_id
        );
        assert!(open_generation_directory(&db, &update, &root, MANIFEST, Mode::Recovery).is_err());
        Ok(())
    }

    #[test]
    fn uncheckpointed_store_is_retained_without_adoption() -> Result<()> {
        let fixture = Fixture::new()?;
        let (root, journal) = fixture.directories()?;
        let db = Catalog::open(journal.path())?;
        let install = operation(&db, &root, OperationKind::Install)?;
        save(&db, &install, PLAN, MANIFEST)?;
        save(&db, &install, ROOT_OBJECT, &root.identity()?)?;
        assert!(db.intent(&install, STORE_OBJECT)?);
        let store = root.create_child(STORE)?;
        store.create_file(SENTINEL)?.write_all(b"retained")?;
        let store_id = store.identity()?;

        assert!(open_generation_directory(&db, &install, &root, MANIFEST, Mode::Setup).is_err());
        assert!(open_generation_directory(&db, &install, &root, MANIFEST, Mode::Recovery).is_err());
        assert_eq!(read(&db, &install, STORE_OBJECT)?, None);
        assert_eq!(store.identity()?, store_id);
        assert_eq!(fs::read(store.path().join(SENTINEL))?, b"retained");
        assert!(!store.path().join(MANIFEST).exists());
        Ok(())
    }

    #[test]
    fn uncheckpointed_generation_needs_the_creators_recorded_identity() -> Result<()> {
        let fixture = Fixture::new()?;
        let (root, journal) = fixture.directories()?;
        let db = Catalog::open(journal.path())?;
        let install = operation(&db, &root, OperationKind::Install)?;
        save(&db, &install, PLAN, MANIFEST)?;
        save(&db, &install, ROOT_OBJECT, &root.identity()?)?;
        assert!(db.intent(&install, STORE_OBJECT)?);
        let store = root.create_child(STORE)?;
        save(&db, &install, STORE_OBJECT, &store.identity()?)?;
        assert!(db.intent(&install, GENERATION_OBJECT)?);
        let generation = store.create_child(MANIFEST)?;
        generation.create_file(SENTINEL)?.write_all(b"retained")?;
        let identity = generation.identity()?;

        assert!(open_generation_directory(&db, &install, &root, MANIFEST, Mode::Setup).is_err());
        assert!(open_generation_directory(&db, &install, &root, MANIFEST, Mode::Recovery).is_err());
        assert_eq!(read(&db, &install, GENERATION_OBJECT)?, None);
        assert_eq!(fs::read(generation.path().join(SENTINEL))?, b"retained");

        // Checkpoint the object from the original, still-pinned create handle
        // and leave the verified-directory step pending for recovery.
        save(&db, &install, GENERATION_OBJECT, &identity)?;
        let recorded = open_generation_directory(&db, &install, &root, MANIFEST, Mode::Recovery)?;
        assert_eq!(recorded.identity()?, identity);
        assert!(!db.step_pending(&install, GENERATION_OBJECT)?);
        Ok(())
    }

    #[test]
    fn a_recorded_generation_moved_under_a_substitute_store_cannot_be_staged() -> Result<()> {
        let fixture = Fixture::new()?;
        let (root, journal) = fixture.directories()?;
        let db = Catalog::open(journal.path())?;
        let install = operation(&db, &root, OperationKind::Install)?;
        let generation = open_generation_directory(&db, &install, &root, MANIFEST, Mode::Setup)?;
        let identity = generation.identity()?;
        drop(generation);
        let store_path = root.path().join(STORE);
        let displaced = root.path().join(DISPLACED);
        fs::rename(&store_path, &displaced)?;
        let substitute = root.create_child(STORE)?;
        fs::rename(displaced.join(MANIFEST), store_path.join(MANIFEST))?;
        let old_generation = substitute.open_child(MANIFEST)?;
        assert_eq!(old_generation.identity()?, identity);
        let stage = Stage::new(
            &old_generation,
            &identity,
            Manifest {
                id: MANIFEST,
                app_sha256: MANIFEST,
                app_size: 1,
            },
            "12345678123456781234567812345678",
        )?;

        assert!(open_generation_directory(&db, &install, &root, MANIFEST, Mode::Recovery).is_err());
        assert!(require_stage_directory(&db, &install, &stage).is_err());
        assert!(old_generation.is_empty()?);
        Ok(())
    }
}
