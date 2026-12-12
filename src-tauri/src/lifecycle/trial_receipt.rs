//! Bind a parent-observed isolated probe to the pending staged generation.
//! The coordinator owns the outer admission for the entire sequence.

use super::{
    blocked,
    catalog::{Catalog, Operation},
    generation_journal as journal,
    probe_parent::ProbeCompleted,
    Result,
};

const TRIAL: &str = "trial-verified";
const PLAN: &str = "probe-admission";
const CHILD: &str = "probe-child";
const BROWSER: &str = "probe-completion";

fn identity_value((pid, created): (u32, u64)) -> String {
    format!("{pid}:{created}")
}

fn plan_value(installation: &str, manifest: &str, nonce: &[u8; 16]) -> String {
    let nonce: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    format!("{installation}|{manifest}|{nonce}")
}

/// Persist a fresh trial attempt before creating the suspended process.
pub fn prepare(
    db: &Catalog,
    operation: &Operation,
    installation: &str,
    manifest: &str,
    nonce: &[u8; 16],
) -> Result<()> {
    if *nonce == [0; 16] {
        return Err(blocked("A startup trial requires a fresh nonce."));
    }
    journal::verified_receipt(db, operation, installation, manifest)?;
    if !db.intent(operation, TRIAL)? || journal::read(db, operation, PLAN)?.is_some() {
        return Err(blocked(
            "A startup trial admission already exists. Reconcile it before attempting another run.",
        ));
    }
    journal::save(
        db,
        operation,
        PLAN,
        &plan_value(installation, manifest, nonce),
    )?;
    Ok(())
}

/// Bind the owned child returned by the coordinator's pinned spawn, before
/// the parent resumes it. On an uncertain launch, leave admission pending.
pub fn bind_child(
    db: &Catalog,
    operation: &Operation,
    installation: &str,
    manifest: &str,
    nonce: &[u8; 16],
    child: (u32, u64),
) -> Result<()> {
    if child.0 == 0
        || child.1 == 0
        || !db.step_pending(operation, TRIAL)?
        || journal::read(db, operation, PLAN)?.as_deref()
            != Some(plan_value(installation, manifest, nonce).as_str())
    {
        return Err(blocked("The startup trial admission changed."));
    }
    journal::save(db, operation, CHILD, &identity_value(child))?;
    Ok(())
}

/// Only the parent transport can construct the completion. A child ACK,
/// caller string, or generic verified step is insufficient.
pub fn complete(
    db: &Catalog,
    operation: &Operation,
    installation: &str,
    manifest: &str,
    proof: &ProbeCompleted,
) -> Result<()> {
    journal::verified_receipt(db, operation, installation, manifest)?;
    if !db.step_pending(operation, TRIAL)?
        || journal::read(db, operation, PLAN)?.as_deref()
            != Some(plan_value(installation, manifest, &proof.nonce()).as_str())
        || journal::read(db, operation, CHILD)?.as_deref()
            != Some(identity_value(proof.child()).as_str())
    {
        return Err(blocked(
            "The completed startup trial belongs to a different admission.",
        ));
    }
    journal::save(db, operation, BROWSER, &identity_value(proof.browser()))?;
    db.mark_verified(operation, TRIAL)?;
    Ok(())
}

/// Verify that publication is authorized by this operation's sealed probe,
/// in addition to verifying each on-disk generation and its receipt.
pub(super) fn require_completed(
    db: &Catalog,
    operation: &Operation,
    installation: &str,
    manifest: &str,
) -> Result<()> {
    let plan = journal::read(db, operation, PLAN)?.unwrap_or_default();
    let Some((binding, nonce)) = plan.rsplit_once('|') else {
        return Err(blocked("The authenticated startup trial needs recovery."));
    };
    let child = read_identity(db, operation, CHILD)?;
    let browser = read_identity(db, operation, BROWSER)?;
    if db.step_pending(operation, TRIAL)?
        || binding != format!("{installation}|{manifest}")
        || nonce.len() != 32
        || !nonce
            .bytes()
            .all(|n| n.is_ascii_digit() || (b'a'..=b'f').contains(&n))
        || nonce.bytes().all(|n| n == b'0')
        || child.0 == browser.0
        || browser.1 < child.1
    {
        return Err(blocked("The authenticated startup trial needs recovery."));
    }
    journal::verified_receipt(db, operation, installation, manifest)?;
    Ok(())
}

fn read_identity(db: &Catalog, operation: &Operation, key: &str) -> Result<(u32, u64)> {
    let value = journal::read(db, operation, key)?.unwrap_or_default();
    let Some((pid, creation)) = value.split_once(':') else {
        return Err(blocked("The probe process identity is missing."));
    };
    let identity = (pid.parse()?, creation.parse()?);
    if identity.0 == 0 || identity.1 == 0 || identity_value(identity) != value {
        return Err(blocked("The probe process identity is invalid."));
    }
    Ok(identity)
}
