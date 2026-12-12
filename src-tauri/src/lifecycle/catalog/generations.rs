//! Catalog transactions for immutable application generations.

use super::{
    validate_text, Catalog, CatalogError, Cell, Operation, OperationKind, Param, Result,
    GENERATION_SCHEMA_VERSION, SCHEMA_VERSION,
};
use crate::generation_journal;

pub(super) const GENERATION_SCHEMA: &[(&str, &str)] = &[
    (
        "application_generations",
        "CREATE TABLE application_generations (
             installation TEXT NOT NULL,
             manifest TEXT NOT NULL,
             operation_id INTEGER NOT NULL REFERENCES operations(id),
             evidence TEXT NOT NULL,
             PRIMARY KEY (installation, manifest),
             UNIQUE (operation_id)
         )",
    ),
    (
        "generation_selection",
        "CREATE TABLE generation_selection (
             installation TEXT NOT NULL PRIMARY KEY,
             target TEXT NOT NULL UNIQUE,
             active_manifest TEXT NOT NULL,
             previous_manifest TEXT,
             sequence INTEGER NOT NULL CHECK (sequence > 0),
             operation_id INTEGER NOT NULL REFERENCES operations(id),
             launch_state TEXT NOT NULL CHECK (launch_state IN ('pending', 'healthy', 'repair')),
             launch_nonce TEXT,
             proof TEXT NOT NULL,
             CHECK (previous_manifest IS NULL OR active_manifest <> previous_manifest),
             FOREIGN KEY (installation, active_manifest)
                 REFERENCES application_generations(installation, manifest),
             FOREIGN KEY (installation, previous_manifest)
                 REFERENCES application_generations(installation, manifest)
         )",
    ),
    (
        "generation_fallbacks",
        "CREATE TABLE generation_fallbacks (
             installation TEXT NOT NULL,
             sequence INTEGER NOT NULL CHECK (sequence > 0),
             failed_manifest TEXT NOT NULL,
             operation_id INTEGER NOT NULL REFERENCES operations(id),
             PRIMARY KEY (installation, sequence),
             UNIQUE (installation, failed_manifest),
             FOREIGN KEY (installation, failed_manifest)
                 REFERENCES application_generations(installation, manifest)
         )",
    ),
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GenerationSelection {
    pub target: String,
    pub active: String,
    pub previous: Option<String>,
    pub sequence: i64,
    pub operation_id: i64,
    pub launch_state: String,
    pub launch_nonce: Option<String>,
}

impl GenerationSelection {
    pub(super) fn proof_value(&self) -> String {
        format!(
            "{}|{}|{}|{}|{}|{}|{}",
            self.sequence,
            self.operation_id,
            self.active,
            self.previous.as_deref().unwrap_or_default(),
            self.launch_state,
            self.launch_nonce.as_deref().unwrap_or_default(),
            self.target
        )
    }
}

fn manifest_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|ch| ch.is_ascii_digit() || (b'a'..=b'f').contains(&ch))
}

impl Catalog {
    /// Caller must first verify a discoverable recovery worker, its receipt, and
    /// the replacement launcher and registration. Metadata alone cannot do so.
    /// The migration and initial selection are one transaction.
    pub fn cutover_generations(
        &self,
        operation: &Operation,
        installation: &str,
        manifest: &str,
    ) -> Result<()> {
        if !matches!(
            operation.kind,
            OperationKind::Install | OperationKind::Update
        ) || !manifest_digest(manifest)
        {
            return Err(CatalogError::InvalidRequest);
        }
        validate_text(installation, 4096)?;
        if installation.is_empty() {
            return Err(CatalogError::InvalidRequest);
        }
        self.db.transaction(|| {
            self.require_pending(operation)?;
            if generation_journal::read(self, operation, "flat-image-plan")?.is_some() {
                crate::trial_receipt::require_completed(self, operation, installation, manifest)
                    .map_err(|_| CatalogError::RecoveryRequired)?;
            }
            if self.db.query("PRAGMA user_version", &[])? != [vec![Cell::Integer(SCHEMA_VERSION)]]
                || !self.schema_matches(false)?
            {
                return Err(CatalogError::UnsupportedSchema);
            }
            if !self.db.query("PRAGMA foreign_key_check", &[])?.is_empty() {
                return Err(CatalogError::JournalConflict);
            }
            // Required external steps were journaled and checked by the caller.
            if self.step_pending(operation, "recovery-entry")?
                || self.step_pending(operation, "launcher-registration")?
                || self.step_pending(operation, "verified-generation")?
                || self.step_pending(operation, "quiesced")?
                || self.step_pending(operation, "trial-verified")?
            {
                return Err(CatalogError::RecoveryRequired);
            }
            let receipt =
                generation_journal::verified_receipt(self, operation, installation, manifest)?;
            for (_, ddl) in GENERATION_SCHEMA {
                self.db.query(ddl, &[])?;
            }
            self.db.query(
                "INSERT INTO application_generations(installation,manifest,operation_id,evidence)
                 VALUES (?1,?2,?3,?4)",
                &[
                    Param::Text(installation),
                    Param::Text(manifest),
                    Param::Integer(operation.id),
                    Param::Text(&receipt.verified_value()),
                ],
            )?;
            self.store_selection(
                installation,
                &GenerationSelection {
                    target: operation.target.clone(),
                    active: manifest.to_owned(),
                    previous: None,
                    sequence: 1,
                    operation_id: operation.id,
                    launch_state: "pending".into(),
                    launch_nonce: None,
                },
            )?;
            self.intent(operation, "generation-cutover")?;
            self.mark_verified(operation, "generation-cutover")?;
            self.db.query(
                &format!("PRAGMA user_version = {GENERATION_SCHEMA_VERSION}"),
                &[],
            )?;
            if !self.schema_matches(true)? {
                return Err(CatalogError::UnsupportedSchema);
            }
            if !self.db.query("PRAGMA foreign_key_check", &[])?.is_empty()
                || self.generation_selection(installation)?.is_none()
            {
                return Err(CatalogError::JournalConflict);
            }
            Ok(())
        })
    }

    /// A selection is a locator, never permission to launch. The caller must
    /// open and authenticate the sealed manifest and pinned payload.
    pub fn generation_selection(&self, installation: &str) -> Result<Option<GenerationSelection>> {
        validate_text(installation, 4096)?;
        let rows = self.db.query(
            "SELECT active_manifest, COALESCE(previous_manifest,''), sequence, operation_id,
                    launch_state, COALESCE(launch_nonce,''), target, proof
             FROM generation_selection WHERE installation=?1",
            &[Param::Text(installation)],
        )?;
        let Some(row) = rows.first() else {
            return Ok(None);
        };
        match row.as_slice() {
            [Cell::Text(active), Cell::Text(previous), Cell::Integer(sequence), Cell::Integer(operation_id), Cell::Text(state), Cell::Text(nonce), Cell::Text(target), Cell::Text(proof)]
                if manifest_digest(active)
                    && (previous.is_empty()
                        || (previous != active && manifest_digest(previous)))
                    && *sequence > 0
                    && *operation_id > 0
                    && !target.is_empty()
                    && matches!(state.as_str(), "pending" | "healthy" | "repair")
                    && (manifest_digest(nonce) || (nonce.is_empty() && state == "pending")) =>
            {
                let selection = GenerationSelection {
                    target: target.clone(),
                    active: active.clone(),
                    previous: (!previous.is_empty()).then(|| previous.clone()),
                    sequence: *sequence,
                    operation_id: *operation_id,
                    launch_state: state.clone(),
                    launch_nonce: (!nonce.is_empty()).then(|| nonce.clone()),
                };
                let context = format!("Yomikura/P1/selection/{installation}");
                let value = crate::windows::open_evidence(proof, &context)
                    .map_err(|_| CatalogError::JournalConflict)?;
                if value != selection.proof_value() {
                    return Err(CatalogError::JournalConflict);
                }
                self.verify_selection_operation(&selection)?;
                self.generation_receipt(installation, &selection.active, &selection.target)?;
                if let Some(previous) = &selection.previous {
                    self.generation_receipt(installation, previous, &selection.target)?;
                }
                Ok(Some(selection))
            }
            _ => Err(CatalogError::JournalConflict),
        }
    }

    fn verify_selection_operation(&self, selection: &GenerationSelection) -> Result<()> {
        let rows = self.db.query(
            "SELECT kind,target,state FROM operations WHERE id=?1",
            &[Param::Integer(selection.operation_id)],
        )?;
        let [row] = rows.as_slice() else {
            return Err(CatalogError::JournalConflict);
        };
        let [Cell::Text(kind), Cell::Text(target), Cell::Text(state)] = row.as_slice() else {
            return Err(CatalogError::JournalConflict);
        };
        let kind = OperationKind::parse(kind)?;
        if target != &selection.target
            || !matches!(kind, OperationKind::Install | OperationKind::Update)
        {
            return Err(CatalogError::JournalConflict);
        }
        let operation = Operation {
            id: selection.operation_id,
            kind,
            target: target.clone(),
        };
        let accepted = match state.as_str() {
            "pending" => selection.launch_state == "pending" && selection.launch_nonce.is_none(),
            "complete" => !self.step_pending(&operation, "verified-shell")?,
            "rolled-back" => {
                !self.step_pending(&operation, "verified-shell")?
                    && !self.step_pending(&operation, "generation-fallback")?
            }
            _ => false,
        };
        if !accepted {
            return Err(CatalogError::JournalConflict);
        }
        Ok(())
    }

    /// Returns authenticated staging facts. The launcher must still verify
    /// the pinned on-disk generation and file object before running it.
    pub fn generation_receipt(
        &self,
        installation: &str,
        manifest: &str,
        target: &str,
    ) -> Result<generation_journal::GenerationReceipt> {
        let rows = self.db.query(
            "SELECT o.id,o.kind,o.target,g.evidence FROM application_generations g
             JOIN operations o ON o.id=g.operation_id WHERE g.installation=?1 AND g.manifest=?2",
            &[Param::Text(installation), Param::Text(manifest)],
        )?;
        let [row] = rows.as_slice() else {
            return Err(CatalogError::JournalConflict);
        };
        let [Cell::Integer(id), Cell::Text(kind), Cell::Text(recorded_target), Cell::Text(receipt)] =
            row.as_slice()
        else {
            return Err(CatalogError::JournalConflict);
        };
        if recorded_target != target {
            return Err(CatalogError::JournalConflict);
        }
        let operation = Operation {
            id: *id,
            kind: OperationKind::parse(kind)?,
            target: recorded_target.clone(),
        };
        let original =
            generation_journal::verified_receipt(self, &operation, installation, manifest)?;
        if &original.verified_value() != receipt {
            return Err(CatalogError::JournalConflict);
        }
        Ok(original)
    }

    fn store_selection(&self, installation: &str, selection: &GenerationSelection) -> Result<()> {
        let proof = crate::windows::seal_evidence(
            &selection.proof_value(),
            &format!("Yomikura/P1/selection/{installation}"),
        )?;
        self.db.query(
            "INSERT INTO generation_selection(installation,target,active_manifest,previous_manifest,sequence,
                operation_id,launch_state,launch_nonce,proof)
             VALUES (?1,?2,?3,NULLIF(?4,''),?5,?6,?7,NULLIF(?8,''),?9)
             ON CONFLICT(installation) DO UPDATE SET active_manifest=excluded.active_manifest,
                previous_manifest=excluded.previous_manifest,sequence=excluded.sequence,
                operation_id=excluded.operation_id,launch_state=excluded.launch_state,
                launch_nonce=excluded.launch_nonce,proof=excluded.proof",
            &[
                Param::Text(installation),
                Param::Text(&selection.target),
                Param::Text(&selection.active),
                Param::Text(selection.previous.as_deref().unwrap_or_default()),
                Param::Integer(selection.sequence),
                Param::Integer(selection.operation_id),
                Param::Text(&selection.launch_state),
                Param::Text(selection.launch_nonce.as_deref().unwrap_or_default()),
                Param::Text(&proof),
            ],
        )?;
        Ok(())
    }

    pub fn activate_generation(
        &self,
        operation: &Operation,
        installation: &str,
        expected: &GenerationSelection,
        manifest: &str,
    ) -> Result<()> {
        if operation.kind != OperationKind::Update
            || expected.target != operation.target
            || !manifest_digest(manifest)
            || expected.active == manifest
            || expected.launch_state != "healthy"
        {
            return Err(CatalogError::InvalidRequest);
        }
        let sequence = expected
            .sequence
            .checked_add(1)
            .ok_or(CatalogError::JournalConflict)?;
        self.db.transaction(|| {
            self.require_pending(operation)?;
            if self.generation_selection(installation)?.as_ref() != Some(expected)
                || self.step_pending(operation, "verified-generation")?
                || self.step_pending(operation, "quiesced")?
                || self.step_pending(operation, "trial-verified")?
            {
                return Err(CatalogError::RecoveryRequired);
            }
            if !self.db.query(
                "SELECT 1 FROM generation_fallbacks WHERE installation=?1 AND failed_manifest=?2",
                &[Param::Text(installation), Param::Text(manifest)],
            )?.is_empty() {
                return Err(CatalogError::RecoveryRequired);
            }
            let receipt =
                generation_journal::verified_receipt(self, operation, installation, manifest)?;
            self.db.query(
                "INSERT INTO application_generations(installation,manifest,operation_id,evidence)
                 VALUES (?1,?2,?3,?4)",
                &[
                    Param::Text(installation),
                    Param::Text(manifest),
                    Param::Integer(operation.id),
                    Param::Text(&receipt.verified_value()),
                ],
            )?;
            self.store_selection(
                installation,
                &GenerationSelection {
                    target: operation.target.clone(),
                    active: manifest.to_owned(),
                    previous: Some(expected.active.clone()),
                    sequence,
                    operation_id: operation.id,
                    launch_state: "pending".into(),
                    launch_nonce: None,
                },
            )?;
            self.intent(operation, "generation-activation")?;
            self.mark_verified(operation, "generation-activation")?;
            Ok(())
        })
    }

    pub fn begin_generation_launch(
        &self,
        installation: &str,
        expected: &GenerationSelection,
        nonce: &str,
    ) -> Result<()> {
        if expected.launch_state != "pending"
            || expected.launch_nonce.is_some()
            || !manifest_digest(nonce)
        {
            return Err(CatalogError::InvalidRequest);
        }
        self.change_launch(installation, expected, "pending", nonce)
    }

    /// Call after proving the run's acknowledgement and child identity, or
    /// after determining the exact recorded trial failed.
    pub fn record_generation_health(
        &self,
        installation: &str,
        expected: &GenerationSelection,
        nonce: &str,
        healthy: bool,
    ) -> Result<()> {
        if expected.launch_state != "pending" || expected.launch_nonce.as_deref() != Some(nonce) {
            return Err(CatalogError::InvalidRequest);
        }
        self.change_launch(
            installation,
            expected,
            if healthy { "healthy" } else { "repair" },
            nonce,
        )
    }

    fn change_launch(
        &self,
        installation: &str,
        expected: &GenerationSelection,
        state: &str,
        nonce: &str,
    ) -> Result<()> {
        self.db.transaction(|| {
            if self.generation_selection(installation)?.as_ref() != Some(expected)
                || !self.pending()?.is_empty()
            {
                return Err(CatalogError::RecoveryRequired);
            }
            let mut next = expected.clone();
            next.launch_state = state.to_owned();
            next.launch_nonce = Some(nonce.to_owned());
            self.store_selection(installation, &next)
        })
    }

    /// Switch only after the caller has verified predecessor compatibility
    /// and stopped the failed generation. The bad digest remains recorded.
    pub fn begin_generation_fallback(
        &self,
        installation: &str,
        failed: &GenerationSelection,
    ) -> Result<Operation> {
        self.begin_operation(
            OperationKind::Update,
            &failed.target,
            &[],
            Some((installation, failed)),
        )
    }

    pub fn fallback_generation(
        &self,
        operation: &Operation,
        installation: &str,
        failed: &GenerationSelection,
    ) -> Result<()> {
        let previous = failed
            .previous
            .as_deref()
            .ok_or(CatalogError::RecoveryRequired)?;
        if operation.kind != OperationKind::Update
            || failed.target != operation.target
            || failed.launch_state != "pending"
            || failed.launch_nonce.is_none()
        {
            return Err(CatalogError::InvalidRequest);
        }
        let sequence = failed
            .sequence
            .checked_add(1)
            .ok_or(CatalogError::JournalConflict)?;
        self.db.transaction(|| {
            self.require_pending(operation)?;
            if self.generation_selection(installation)?.as_ref() != Some(failed)
                || generation_journal::read(self, operation, "fallback-selection")?
                    .as_deref() != Some(failed.proof_value().as_str())
                || self.step_pending(operation, "rollback-compatible")?
                || self.step_pending(operation, "quiesced")?
            {
                return Err(CatalogError::RecoveryRequired);
            }
            self.db.query(
                "INSERT INTO generation_fallbacks(installation,sequence,failed_manifest,operation_id)
                 VALUES (?1,?2,?3,?4)",
                &[Param::Text(installation), Param::Integer(failed.sequence), Param::Text(&failed.active), Param::Integer(operation.id)],
            )?;
            self.store_selection(installation, &GenerationSelection {
                target: operation.target.clone(),
                active: previous.to_owned(),
                previous: None,
                sequence,
                operation_id: operation.id,
                launch_state: "pending".into(),
                launch_nonce: None,
            })?;
            self.intent(operation, "generation-fallback")?;
            self.mark_verified(operation, "generation-fallback")?;
            Ok(())
        })
    }
}
