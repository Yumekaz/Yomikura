//! Journal adapter for the staged one-leaf package. Callers must first hold
//! installation admission and authenticate the exact package manifest.

use super::generation_directories::{GENERATION_OBJECT, PLAN, ROOT_OBJECT, STORE_OBJECT};
use super::{blocked, catalog, generation_stage::Stage, paths::Directory, windows, Result};
use std::fs::File;

pub struct GenerationReceipt {
    pub install_object: String,
    pub store_object: String,
    pub directory_object: String,
    pub app_object: String,
    pub app_sha256: String,
    pub app_size: u64,
}

impl GenerationReceipt {
    pub(super) fn verified_value(&self) -> String {
        format!(
            "{}|{}|{}|{}|{}|{}",
            self.install_object,
            self.store_object,
            self.directory_object,
            self.app_object,
            self.app_sha256,
            self.app_size
        )
    }
}

fn domain(operation: &catalog::Operation, key: &str) -> String {
    format!(
        "Yomikura/P1/{}/{:?}/{key}/{}",
        operation.id, operation.kind, operation.target
    )
}

pub(super) fn read(
    db: &catalog::Catalog,
    operation: &catalog::Operation,
    key: &str,
) -> catalog::Result<Option<String>> {
    db.evidence(operation, key)?
        .map(|value| {
            windows::open_evidence(&value, &domain(operation, key))
                .map_err(|_| catalog::CatalogError::JournalConflict)
        })
        .transpose()
}

pub(super) fn save(
    db: &catalog::Catalog,
    operation: &catalog::Operation,
    key: &str,
    value: &str,
) -> catalog::Result<()> {
    if let Some(recorded) = read(db, operation, key)? {
        return if recorded == value {
            Ok(())
        } else {
            Err(catalog::CatalogError::JournalConflict)
        };
    }
    db.set_evidence(
        operation,
        key,
        &windows::seal_evidence(value, &domain(operation, key))?,
    )
}

pub(super) fn verified_receipt(
    db: &catalog::Catalog,
    operation: &catalog::Operation,
    installation: &str,
    manifest: &str,
) -> catalog::Result<GenerationReceipt> {
    use catalog::CatalogError;

    if db.step_pending(operation, "verified-generation")? {
        return Err(CatalogError::RecoveryRequired);
    }
    let binding = read(db, operation, "stage-binding")?.ok_or(CatalogError::JournalConflict)?;
    let object = read(db, operation, "stage-object")?.ok_or(CatalogError::JournalConflict)?;
    let root = read(db, operation, ROOT_OBJECT)?;
    let directories = read(db, operation, PLAN)?;
    let store = read(db, operation, STORE_OBJECT)?;
    let directory = read(db, operation, GENERATION_OBJECT)?;
    let components: Vec<_> = binding.split('|').collect();
    let ["Yomikura/P1/stage/v1", bound_manifest, app_sha, app_size, bound_directory, _] =
        components.as_slice()
    else {
        return Err(CatalogError::JournalConflict);
    };
    if root.as_deref() != Some(installation)
        || directories.as_deref() != Some(manifest)
        || store.as_deref().unwrap_or_default().is_empty()
        || directory.as_deref() != Some(*bound_directory)
        || *bound_manifest != manifest
        || object.is_empty()
        || db.step_pending(operation, STORE_OBJECT)?
        || db.step_pending(operation, GENERATION_OBJECT)?
    {
        return Err(CatalogError::JournalConflict);
    }
    let app_size = app_size
        .parse()
        .map_err(|_| CatalogError::JournalConflict)?;
    if app_sha.len() != 64
        || !app_sha
            .bytes()
            .all(|ch| ch.is_ascii_digit() || (b'a'..=b'f').contains(&ch))
        || !(1..=windows::MAX_PACKAGE_FILE).contains(&app_size)
    {
        return Err(CatalogError::JournalConflict);
    }
    Ok(GenerationReceipt {
        install_object: installation.to_owned(),
        store_object: store.ok_or(CatalogError::JournalConflict)?,
        directory_object: (*bound_directory).to_owned(),
        app_object: object,
        app_sha256: (*app_sha).to_owned(),
        app_size,
    })
}

pub fn stage_generation(
    db: &catalog::Catalog,
    operation: &catalog::Operation,
    stage: &Stage<'_>,
    source: Option<&Directory>,
) -> Result<File> {
    if !matches!(
        operation.kind,
        catalog::OperationKind::Install | catalog::OperationKind::Update
    ) {
        return Err(blocked("Only Setup or update can stage a generation."));
    }
    super::generation_directories::require_stage_directory(db, operation, stage)?;
    let binding = stage.binding()?;
    match read(db, operation, "stage-binding")? {
        Some(existing) if existing != binding => {
            return Err(blocked(
                "The staged generation differs from the pending operation.",
            ));
        }
        Some(_) => {}
        None if source.is_some() => save(db, operation, "stage-binding", &binding)?,
        None => {
            return Err(blocked(
                "Retry with the verified installer to stage this generation.",
            ))
        }
    }
    let creating = db.intent(operation, "create-generation-draft")?;
    let identity = match read(db, operation, "stage-object")? {
        Some(identity) => identity,
        None if creating && source.is_some() => {
            let identity = stage.create_draft()?;
            save(db, operation, "stage-object", &identity)?;
            identity
        }
        None => {
            return Err(blocked(
                "The pending generation has no verified draft identity.",
            ))
        }
    };
    db.mark_verified(operation, "create-generation-draft")?;
    if db.intent(operation, "verify-generation-draft")? {
        if let Err(error) = stage.verify_draft(&identity) {
            let Some(source) = source else {
                return Err(error.into());
            };
            stage.prepare(source, &identity)?;
        }
        db.mark_verified(operation, "verify-generation-draft")?;
    }
    db.intent(operation, "verified-generation")?;
    // A catalog commit and the NTFS rename have separate durability
    // boundaries. Replay also handles a verified draft whose rename was lost.
    let file = stage.replay_publication(&identity)?;
    db.mark_verified(operation, "verified-generation")?;
    Ok(file)
}
