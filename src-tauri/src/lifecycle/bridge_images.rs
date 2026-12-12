//! Recoverable transition of the flat application and legacy uninstall
//! images. The integration holds launch admission and shell ownership.

use super::{
    blocked,
    catalog::{Catalog, Operation, OperationKind},
    digest, evidence, file_identity, fingerprint, generation_journal,
    launch_admission::{FlatImage, FlatLaunchExclusion},
    legacy_bridge::LEGACY_UNINSTALLER,
    matches_file,
    paths::Directory,
    windows, Result, APP,
};
use std::{
    fs::File,
    io::{Seek, Write},
};

pub struct FlatPlan<'a> {
    pub nonce: &'a str,
    pub original_app: &'a str,
    pub original_remove: &'a str,
    pub launcher_sha256: &'a str,
}

const LAUNCHER_SOURCE: &str = "yomikura-app-launcher.exe";

/// Retained until shell and catalog cutover are reconciled.
pub struct SwitchedImages<'a> {
    _launcher: File,
    _historical: [FlatLaunchExclusion<'a>; 2],
}

pub struct BridgeImages<'a> {
    root: &'a Directory,
    db: &'a Catalog,
    operation: &'a Operation,
    plan: FlatPlan<'a>,
    draft: String,
}

impl<'a> BridgeImages<'a> {
    pub fn open(
        root: &'a Directory,
        db: &'a Catalog,
        operation: &'a Operation,
        plan: FlatPlan<'a>,
    ) -> Result<Self> {
        FlatImage::Application.retained_leaf(plan.nonce)?;
        let root_identity = root.identity()?;
        if operation.kind != OperationKind::Update
            || root.path().to_str() != Some(&operation.target)
            || db.pending()?.as_slice() != [operation.clone()]
            || evidence(db, operation, "root")?.as_deref() != Some(&root_identity)
            || plan.original_app.is_empty()
            || plan.original_remove.is_empty()
            || !is_digest(plan.launcher_sha256)
            || digest(plan.original_app) == plan.launcher_sha256
        {
            return Err(blocked("Invalid flat bridge image plan."));
        }
        generation_journal::save(
            db,
            operation,
            "flat-image-plan",
            &format!(
                "{root_identity}|{}|{}|{}|{}",
                plan.nonce, plan.original_app, plan.original_remove, plan.launcher_sha256
            ),
        )?;
        let draft = format!(".p1-launcher-{}.pending", plan.nonce);
        Ok(Self {
            root,
            db,
            operation,
            plan,
            draft,
        })
    }

    /// Stage all launcher bytes before any flat file is touched. The private
    /// worker may later resume using the sealed draft, even without Setup.
    pub fn stage_launcher(&self, input: Option<&Directory>) -> Result<String> {
        if let Some(receipt) = self.read("bridge-launcher-bytes")? {
            let current = fingerprint(self.root, APP)?;
            let staged = fingerprint(self.root, &self.draft)?;
            if current.as_deref() == Some(&receipt) && staged.is_none() {
                self.db
                    .step_pending(self.operation, "publish-bridge-launcher")?;
                self.db
                    .mark_verified(self.operation, "stage-bridge-launcher")?;
                return Ok(receipt);
            }
            if current.as_deref() != Some(&receipt) && staged.as_deref() == Some(&receipt) {
                self.db
                    .mark_verified(self.operation, "stage-bridge-launcher")?;
                return Ok(receipt);
            }
            return Err(blocked(
                "The verified bridge launcher is missing or changed.",
            ));
        }
        let input = input.ok_or_else(|| blocked("Resume staging with the identical installer."))?;
        let mut source = input.open_file(LAUNCHER_SOURCE)?;
        if windows::sha256(&mut source)? != self.plan.launcher_sha256 {
            return Err(blocked("The packaged bridge launcher did not verify."));
        }
        self.db.intent(self.operation, "stage-bridge-launcher")?;
        let mut output = match self.read("bridge-launcher-object")? {
            Some(id) => self
                .root
                .rewrite_file_if(&self.draft, |file| Ok(file_identity(file)? == id))?,
            None => {
                let file = self.root.create_file(&self.draft)?;
                self.save("bridge-launcher-object", &file_identity(&file)?)?;
                file
            }
        };
        source.rewind()?;
        std::io::copy(&mut source, &mut output)?;
        output.flush()?;
        output.sync_all()?;
        let identity = file_identity(&output)?;
        drop(output);
        let receipt = format!("{identity}:{}", self.plan.launcher_sha256);
        if fingerprint(self.root, &self.draft)?.as_deref() != Some(&receipt) {
            return Err(blocked("The staged bridge launcher changed after writing."));
        }
        self.save("bridge-launcher-bytes", &receipt)?;
        self.db
            .mark_verified(self.operation, "stage-bridge-launcher")?;
        Ok(receipt)
    }

    // Read and validate the exact historical pair in their original or
    // retained slots. Return a no-share fence for each live ingress.
    fn exclude(
        &self,
        image: FlatImage,
        source: &str,
        step: &str,
        expected: &str,
        launcher: Option<&str>,
    ) -> Result<(bool, FlatLaunchExclusion<'_>)> {
        let retired = image.retained_leaf(self.plan.nonce)?;
        let held = fingerprint(self.root, &retired)?;
        let live = fingerprint(self.root, source)?;
        if held.as_deref() == Some(expected)
            && (live.is_none() || launcher.is_some_and(|id| live.as_deref() == Some(id)))
        {
            self.db.step_pending(self.operation, step)?;
            return Ok((
                true,
                FlatLaunchExclusion::pin_retained(self.root, image, self.plan.nonce, expected)?,
            ));
        }
        if held.is_some() || live.as_deref() != Some(expected) {
            return Err(blocked("The historical executable slots have changed."));
        }
        let (id, sha) = expected
            .rsplit_once(':')
            .ok_or_else(|| blocked("Invalid historical file receipt."))?;
        Ok((
            false,
            FlatLaunchExclusion::acquire(self.root, image, id, sha)?,
        ))
    }

    /// The caller authenticates the installed recovery entry and the probe
    /// completion before calling. Nothing here writes registry or user data.
    pub(super) fn switch_images<'hold>(
        &'hold self,
        recovery: &'hold super::bridge_recovery::ReadyRecovery<'_>,
        manifest: &str,
    ) -> Result<SwitchedImages<'hold>> {
        if !recovery.belongs_to(self.operation, self.root)? {
            return Err(blocked(
                "The installed recovery entry belongs to a different bridge.",
            ));
        }
        super::trial_receipt::require_completed(
            self.db,
            self.operation,
            &self.root.identity()?,
            manifest,
        )?;
        self.switch_with_idle_check(super::legacy_processes::require_idle_legacy_processes)
    }

    fn switch_with_idle_check(
        &self,
        require_idle: impl FnOnce() -> std::io::Result<()>,
    ) -> Result<SwitchedImages<'_>> {
        for step in [
            super::bridge_recovery::VERIFIED,
            "trial-verified",
            "verified-generation",
        ] {
            if self.db.step_pending(self.operation, step)? {
                return Err(blocked("The bridge prerequisites are not verified."));
            }
        }
        let launcher = self.stage_launcher(None)?;
        let app = self.exclude(
            FlatImage::Application,
            APP,
            "retain-legacy-app",
            self.plan.original_app,
            Some(&launcher),
        )?;
        let remove = self.exclude(
            FlatImage::LegacyUninstaller,
            LEGACY_UNINSTALLER,
            "retain-legacy-remove",
            self.plan.original_remove,
            None,
        )?;
        // No legacy app or registered worker can newly open its original image
        // while the live fences are held. Detached workers and Java must be
        // checked independently, including retries after a partial rename.
        require_idle()?;
        for (step, (was_retained, held)) in [
            ("retain-legacy-remove", &remove),
            ("retain-legacy-app", &app),
        ] {
            self.db.intent(self.operation, step)?;
            if !*was_retained {
                held.rename_to_retained(self.plan.nonce)?;
            }
            self.db.mark_verified(self.operation, step)?;
        }
        self.db.intent(self.operation, "publish-bridge-launcher")?;
        if fingerprint(self.root, APP)?.as_deref() != Some(&launcher)
            && !self
                .root
                .rename_file_if(&self.draft, APP, |f| matches_file(f, &launcher))?
        {
            return Err(blocked("The verified launcher draft is missing."));
        }
        let mut stable = self.root.open_file(APP)?;
        if !matches_file(&mut stable, &launcher)?
            || fingerprint(self.root, LEGACY_UNINSTALLER)?.is_some()
        {
            return Err(blocked(
                "The launcher or historical uninstall slot did not reconcile.",
            ));
        }
        self.db
            .mark_verified(self.operation, "publish-bridge-launcher")?;
        Ok(SwitchedImages {
            _launcher: stable,
            _historical: [remove.1, app.1],
        })
    }

    fn read(&self, key: &str) -> Result<Option<String>> {
        Ok(generation_journal::read(self.db, self.operation, key)?)
    }

    fn save(&self, key: &str, value: &str) -> Result<()> {
        Ok(generation_journal::save(
            self.db,
            self.operation,
            key,
            value,
        )?)
    }
}

fn is_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|ch| ch.is_ascii_digit() || (b'a'..=b'f').contains(&ch))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{begin, launch_admission::FlatImage};
    use std::{fs, path::PathBuf};

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> std::io::Result<Self> {
            let base = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .ok_or_else(|| std::io::Error::other("Use a disposable test root."))?;
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = base.join(format!(
                "yomikura-bridge-images-{}-{now}",
                std::process::id()
            ));
            fs::create_dir(&path)?;
            Ok(Self(path))
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for name in [
                APP,
                LEGACY_UNINSTALLER,
                LAUNCHER_SOURCE,
                "catalog.sqlite3",
                "catalog.sqlite3-journal",
                "maintenance.lock",
                ".p1-flat-00000000000000000000000000000000.retained",
                ".p1-legacy-uninstall-00000000000000000000000000000000.retained",
                ".p1-launcher-00000000000000000000000000000000.pending",
            ] {
                let _ = fs::remove_file(self.0.join(name));
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn both_legacy_fences_hold_at_idle_check_and_source_free_replay_reuses_exact_files(
    ) -> Result<()> {
        let fixture = Fixture::new()?;
        let control = Fixture::new()?;
        let input = Fixture::new()?;
        let root = Directory::open(&fixture.0)?;
        let source = Directory::open(&input.0)?;
        let db = Catalog::open(&control.0)?;
        let nonce = "0".repeat(32);
        fs::copy(std::env::current_exe()?, root.path().join(APP))?;
        fs::copy(
            std::env::current_exe()?,
            root.path().join(LEGACY_UNINSTALLER),
        )?;
        fs::write(
            source.path().join(LAUNCHER_SOURCE),
            b"synthetic stable launcher bytes",
        )?;
        let historical_app = fingerprint(&root, APP)?.unwrap();
        let historical_remove = fingerprint(&root, LEGACY_UNINSTALLER)?.unwrap();
        let sha = windows::sha256(&mut source.open_file(LAUNCHER_SOURCE)?)?;
        let op = begin(
            &db,
            OperationKind::Update,
            root.path().to_str().unwrap(),
            &[("root", &root.identity()?)],
        )?;
        let plan = || FlatPlan {
            nonce: &nonce,
            original_app: &historical_app,
            original_remove: &historical_remove,
            launcher_sha256: &sha,
        };
        let bridge = BridgeImages::open(&root, &db, &op, plan())?;
        let launcher = bridge.stage_launcher(Some(&source))?;
        assert!(bridge
            .switch_with_idle_check(|| panic!("missing checkpoints must be refused"))
            .is_err());
        for step in [
            super::super::bridge_recovery::VERIFIED,
            "trial-verified",
            "verified-generation",
        ] {
            db.intent(&op, step)?;
            db.mark_verified(&op, step)?;
        }
        assert!(bridge
            .switch_with_idle_check(|| {
                for leaf in [APP, LEGACY_UNINSTALLER] {
                    assert!(std::process::Command::new(root.path().join(leaf))
                        .arg("--list")
                        .output()
                        .is_err());
                }
                Err(std::io::Error::other("synthetic live detached worker"))
            })
            .is_err());
        assert_eq!(
            fingerprint(&root, APP)?.as_deref(),
            Some(historical_app.as_str())
        );
        assert_eq!(
            fingerprint(&root, LEGACY_UNINSTALLER)?.as_deref(),
            Some(historical_remove.as_str())
        );

        let step = "retain-legacy-remove";
        db.intent(&op, step)?;
        let (id, digest) = historical_remove.rsplit_once(':').unwrap();
        let held = FlatLaunchExclusion::acquire(&root, FlatImage::LegacyUninstaller, id, digest)?;
        let retained = held.retain_flat_image(&nonce)?;
        drop(source);
        fs::remove_file(input.0.join(LAUNCHER_SOURCE))?;
        drop(bridge);
        drop(db);
        let db = Catalog::open_existing(&control.0)?;
        let bridge = BridgeImages::open(&root, &db, &op, plan())?;
        let pins = bridge.switch_with_idle_check(|| Ok(()))?;
        assert!(root.open_file(&retained).is_err());
        drop(pins);
        drop(bridge.switch_with_idle_check(|| Ok(()))?);
        assert_eq!(fingerprint(&root, APP)?.as_deref(), Some(launcher.as_str()));
        assert!(fingerprint(&root, LEGACY_UNINSTALLER)?.is_none());
        assert_eq!(
            fingerprint(&root, &retained)?.as_deref(),
            Some(historical_remove.as_str())
        );
        Ok(())
    }
}
