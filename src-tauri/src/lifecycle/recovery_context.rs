//! Discover a pending bridge from the existing catalog without authorizing
//! repair. The verified recovery controller must separately admit a worker.

use super::{
    blocked, bridge_recovery, broker,
    catalog::{Catalog, Operation, OperationKind},
    generation_journal, required, Directory, Result,
};
use std::path::Path;

pub struct RecoveryContext {
    // Keep both directory chains pinned until after SQLite drops its lease.
    db: Catalog,
    state: Directory,
    root: Directory,
    operation: Operation,
}

impl RecoveryContext {
    /// Locate a pending operation with sealed bridge evidence. Neither the
    /// command line nor the Registry supplies the installation path. SQLite
    /// can reconcile a hot journal. This does not replay bridge effects.
    pub fn open() -> Result<Option<Self>> {
        Self::open_at(Directory::open(&broker::directory()?)?)
    }

    fn open_at(state: Directory) -> Result<Option<Self>> {
        let db = Catalog::open_existing(state.path())?;
        let operations = db.pending()?;
        let operation = match operations.as_slice() {
            [] => return Ok(None),
            [operation] if operation.kind == OperationKind::Update => operation.clone(),
            _ => return Err(blocked("The catalog has no recoverable flat bridge.")),
        };
        let plan =
            generation_journal::read(&db, &operation, "flat-image-plan")?.ok_or_else(|| {
                blocked("Use the original installer to resume this earlier operation.")
            })?;
        let root = Directory::open(Path::new(&operation.target))?;
        let identity = root.identity()?;
        if root.path().to_str() != Some(operation.target.as_str())
            || required(&db, &operation, "root")? != identity
            || plan.split('|').next() != Some(identity.as_str())
            || db.step_pending(&operation, bridge_recovery::VERIFIED)?
        {
            return Err(blocked(
                "The interrupted bridge or its installed recovery entry changed.",
            ));
        }
        Ok(Some(Self {
            db,
            state,
            root,
            operation,
        }))
    }

    pub fn recovery_entry(&self) -> Result<bridge_recovery::ReadyRecovery<'_>> {
        bridge_recovery::open_installed(&self.db, &self.operation, &self.state, &self.root)
    }

    pub fn operation_id(&self) -> i64 {
        self.operation.id
    }

    #[cfg(yomi_recovery_qualification)]
    pub(super) fn require_qualification(&self, expected_root: &Directory) -> Result<()> {
        let identity = expected_root.identity()?;
        if self.root.identity()? != identity
            || required(&self.db, &self.operation, "recovery-qualification-root")? != identity
            || generation_journal::read(&self.db, &self.operation, "flat-image-plan")?
                != Some(format!("{identity}|read-only-recovery-qualification"))
        {
            return Err(blocked("The pending bridge is not the synthetic recovery fixture."));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::begin;
    use std::{fs, path::PathBuf};

    #[test]
    fn discovery_requires_sealed_bridge_and_exact_root_without_initializing_catalog() -> Result<()>
    {
        let fixtures = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
            .map(PathBuf::from)
            .ok_or_else(|| blocked("Use a disposable test root."))?;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_nanos();
        let location = fixtures.join(format!(
            "yomikura-recovery-context-{}-{now}",
            std::process::id()
        ));
        fs::create_dir(&location)?;
        let result = (|| {
            let parent = Directory::open(&location)?;
            let state = parent.create_child("state")?;
            let root = parent.create_child("install")?;
            let reopen = || RecoveryContext::open_at(parent.open_child("state")?);
            assert!(reopen().is_err());
            assert!(!state.path().join("catalog.sqlite3").exists());
            let db = Catalog::open(state.path())?;
            drop(db);
            assert!(reopen()?.is_none());
            let db = Catalog::open_existing(state.path())?;
            let identity = root.identity()?;
            let target = root.path().to_str().unwrap();
            let op = begin(&db, OperationKind::Update, target, &[("root", &identity)])?;
            drop(db);
            assert!(reopen().is_err());
            let db = Catalog::open_existing(state.path())?;
            generation_journal::save(
                &db,
                &op,
                "flat-image-plan",
                &format!("{identity}|synthetic-plan"),
            )?;
            db.intent(&op, bridge_recovery::VERIFIED)?;
            drop(db);
            assert!(reopen().is_err());
            let db = Catalog::open_existing(state.path())?;
            db.mark_verified(&op, bridge_recovery::VERIFIED)?;
            db.intent(&op, "trial-verified")?;
            db.mark_verified(&op, "trial-verified")?;
            let manifest = "a".repeat(64);
            assert!(
                super::super::trial_receipt::require_completed(&db, &op, &identity, &manifest)
                    .is_err()
            );
            assert!(matches!(
                db.cutover_generations(&op, &identity, &manifest),
                Err(super::super::catalog::CatalogError::RecoveryRequired)
            ));
            drop(db);
            let context = reopen()?.unwrap();
            assert_eq!(context.operation_id(), op.id);
            // This synthetic state path cannot act as the actual installed
            // recovery directory, even after a catalog checkpoint.
            assert!(context.recovery_entry().is_err());
            drop(context);
            drop(root);
            fs::rename(location.join("install"), location.join("previous"))?;
            fs::create_dir(location.join("install"))?;
            assert!(reopen().is_err());
            Ok(())
        })();
        for leaf in [
            "catalog.sqlite3",
            "catalog.sqlite3-journal",
            "maintenance.lock",
        ] {
            let _ = fs::remove_file(location.join("state").join(leaf));
        }
        for leaf in ["state", "install", "previous"] {
            let _ = fs::remove_dir(location.join(leaf));
        }
        let _ = fs::remove_dir(location);
        result
    }
}
