//! First-bridge admission for the receipted, registered P0 layout.
//! No file, registry or catalog effects are performed here.

use super::{
    blocked, broker, catalog::Catalog, digest, file_identity, legacy_bridge::Registration,
    legacy_processes, matches_file, required, windows, Directory, Result, APP, UNINSTALL,
};
use std::{fs::File, path::Path};

pub struct P0Origin<'a> {
    _root: &'a Directory,
    pub operation_id: i64,
    pub root_identity: String,
    pub original_app: String,
    pub original_uninstaller: String,
    // P0 deliberately retained a public uninstaller on upgrade. This
    // additional ingress has its own identity and must remain fenced.
    pub retained_public: Option<PublicControl<'a>>,
    pub broker: BrokerFence<'a>,
    registration: Registration,
}

pub struct PublicControl<'a> {
    pub fingerprint: String,
    _exclusion: super::launch_admission::FlatLaunchExclusion<'a>,
}

impl<'a> PublicControl<'a> {
    fn acquire(root: &'a Directory) -> Result<Option<Self>> {
        use super::launch_admission::{FlatImage, FlatLaunchExclusion};
        use super::legacy_bridge::{is_public_uninstaller_digest, LEGACY_UNINSTALLER};
        let Some(fingerprint) = super::fingerprint(root, LEGACY_UNINSTALLER)? else {
            return Ok(None);
        };
        let (identity, sha) = fingerprint
            .rsplit_once(':')
            .ok_or_else(|| blocked("Invalid historical uninstaller fingerprint."))?;
        if !is_public_uninstaller_digest(sha) {
            return Err(blocked(
                "An unrecognized uninstall.exe was kept. Repair the installation before upgrading.",
            ));
        }
        let exclusion =
            FlatLaunchExclusion::acquire(root, FlatImage::LegacyUninstaller, identity, sha)?;
        Ok(Some(Self {
            fingerprint,
            _exclusion: exclusion,
        }))
    }
}

impl<'a> P0Origin<'a> {
    /// Use before beginning a bridge operation. The caller holds the native
    /// maintenance admission and the existing catalog lease for this state
    /// directory. The same root must remain pinned through cutover.
    pub fn acquire(root: &'a Directory, state: &'a Directory, db: &Catalog) -> Result<Self> {
        if Directory::open(&broker::directory()?)?.identity()? != state.identity()? {
            return Err(blocked(
                "The P0 lifecycle directory is not the registered state directory.",
            ));
        }
        Self::acquire_with_registration(root, state, db, windows::legacy_registration)
    }

    fn acquire_with_registration(
        root: &'a Directory,
        state: &'a Directory,
        db: &Catalog,
        mut read_registration: impl FnMut() -> std::io::Result<Registration>,
    ) -> Result<Self> {
        db.require_legacy_schema(state.path())?;
        if !db.pending()?.is_empty() {
            return Err(blocked(
                "Resolve the pending P0 operation before starting a bridge.",
            ));
        }
        let target = root
            .path()
            .to_str()
            .ok_or_else(|| blocked("The P0 installation location is invalid."))?;
        let receipt = db.latest_complete_install(target)?.ok_or_else(|| {
            blocked("The exact P0 installation has no current completed receipt.")
        })?;
        let root_identity = root.identity()?;
        if required(db, &receipt, "root")? != root_identity {
            return Err(blocked(
                "The P0 installation directory differs from its receipt.",
            ));
        }
        for step in ["app", "uninstaller", "registration"] {
            if db.step_pending(&receipt, step)? {
                return Err(blocked(
                    "The completed P0 receipt has an unverified effect.",
                ));
            }
        }

        let original_app = required(db, &receipt, "app")?;
        let original_uninstaller = required(db, &receipt, "uninstaller")?;
        let broker_sha = required(db, &receipt, "launcher")?;
        let registration = read_registration()?;
        verify_registration(
            root,
            state,
            &required(db, &receipt, "version")?,
            &broker_sha,
            &registration,
        )?;
        let mut app = root.open_file(APP)?;
        let mut uninstaller = root.open_file(UNINSTALL)?;
        if required(db, &receipt, "incoming-app")? != digest(&original_app)
            || required(db, &receipt, "incoming-uninstaller")? != digest(&original_uninstaller)
            || !matches_file(&mut app, &original_app)?
            || !matches_file(&mut uninstaller, &original_uninstaller)?
        {
            return Err(blocked(
                "The installed P0 images differ from their receipt.",
            ));
        }

        // Do not wait for the old broker: it may have dropped the same
        // catalog lease just before starting its NSIS worker. Keep the
        // exclusive broker handle over the later direct image fences and
        // worker census.
        let broker = BrokerFence::pin(state, &broker_sha, None)?;
        let retained_public = PublicControl::acquire(root)?;
        if read_registration()? != registration {
            return Err(blocked("The P0 registration changed during verification."));
        }
        Ok(Self {
            _root: root,
            operation_id: receipt.id,
            root_identity,
            original_app,
            original_uninstaller,
            retained_public,
            broker,
            registration,
        })
    }

    /// Resample after excluding and verifying the flat app and direct NSIS
    /// worker. The caller retains all exclusions and its maintenance lease.
    pub fn require_unchanged_registration(&self) -> Result<()> {
        if windows::legacy_registration()? != self.registration {
            return Err(blocked("The P0 registration changed before cutover."));
        }
        Ok(())
    }
}

fn verify_registration(
    root: &Directory,
    state: &Directory,
    version: &str,
    broker_sha: &str,
    registration: &Registration,
) -> Result<()> {
    let location = registration
        .install_location
        .strip_prefix('"')
        .and_then(|value| value.strip_suffix('"'))
        .ok_or_else(|| blocked("The P0 registration has an invalid installation location."))?;
    if registration.display_name != "Yomikura"
        || registration.publisher != "yomikura"
        || registration.main_binary != APP
        || version.is_empty()
        || registration.version != version
        || registration.vendor_install_location != location
        || registration.display_icon != format!("\"{}\"", Path::new(location).join(APP).display())
        || registration.uninstall_command != broker::command_at(state.path(), root, broker_sha)?
        || Directory::open(Path::new(location))?.identity()? != root.identity()?
    {
        return Err(blocked(
            "The P0 registration differs from the exact receipted layout.",
        ));
    }
    Ok(())
}

pub struct BrokerFence<'a> {
    state: &'a Directory,
    _image: File,
    leaf: String,
    receipt: String,
}

impl<'a> BrokerFence<'a> {
    fn pin(state: &'a Directory, sha: &str, expected: Option<&str>) -> Result<Self> {
        let leaf = broker::launcher_leaf(sha)?;
        let path = state.volume_path()?.join(&leaf);
        windows::require_app_closed(&path)?;
        let mut image = state.exclude_image_open(&leaf)?;
        if windows::sha256(&mut image)? != sha {
            return Err(blocked(
                "The registered P0 broker differs from its receipt.",
            ));
        }
        let receipt = format!("{}|{}:{sha}", state.identity()?, file_identity(&image)?);
        if expected.is_some_and(|receipt_value| receipt_value != receipt) {
            return Err(blocked(
                "The registered P0 broker object changed across recovery.",
            ));
        }
        windows::require_app_closed_while_pinned(&path)?;
        Ok(Self {
            state,
            _image: image,
            leaf,
            receipt,
        })
    }

    /// The caller seals this record to the exact bridge operation before
    /// modifying installed controls. The original P0 receipt only has a digest
    /// for this image, so the bridge records the actual pinned object as well.
    pub fn receipt(&self) -> &str {
        &self.receipt
    }

    /// Requires the previously sealed receipt for this installation and
    /// operation. An already replaced file with the same bytes is refused.
    pub fn reacquire(state: &'a Directory, authenticated_receipt: &str) -> Result<Self> {
        Self::pin(
            state,
            digest(authenticated_receipt),
            Some(authenticated_receipt),
        )
    }

    /// Call after fencing the app and the direct installed NSIS image. Then
    /// run the separate Java and legacy-writer census before any effects.
    pub fn require_idle_removal(&self) -> Result<()> {
        windows::require_app_closed_while_pinned(&self.state.volume_path()?.join(&self.leaf))?;
        legacy_processes::require_idle_p0_removal(&self.leaf)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        begin,
        catalog::{OperationKind, Outcome},
    };
    use std::{
        fs,
        path::PathBuf,
        process::{Child, Command, Stdio},
        time::{Duration, Instant, SystemTime, UNIX_EPOCH},
    };

    const WORKER: &str = "uninstall-worker-517-42.exe";
    const BROKER_READY: &str = "broker-paused";
    const WORKER_READY: &str = "worker-paused";
    const RELEASE: &str = "release";
    const VERSION: &str = "1.0.26";

    struct Fixture {
        root: PathBuf,
        state: PathBuf,
        broker_sha: String,
        broker_leaf: String,
    }

    impl Fixture {
        fn new(executable: bool) -> Result<Self> {
            let tick = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
            let base = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join(format!("p0-bridge-{}-{tick}", std::process::id()));
            fs::create_dir(&base)?;
            let root = base.join("installation");
            let state = base.join("lifecycle");
            fs::create_dir(&root)?;
            fs::create_dir(&state)?;
            fs::write(root.join(APP), b"P0 app fixture")?;
            fs::write(root.join(UNINSTALL), b"P0 worker fixture")?;
            let staged = state.join("broker-source");
            if executable {
                fs::copy(std::env::current_exe()?, &staged)?;
                fs::copy(&staged, state.join(WORKER))?;
            } else {
                fs::write(&staged, b"P0 broker fixture")?;
            }
            let broker_sha = windows::sha256(&mut File::open(&staged)?)?;
            let broker_leaf = broker::launcher_leaf(&broker_sha)?;
            fs::rename(&staged, state.join(&broker_leaf))?;
            Ok(Self {
                root,
                state,
                broker_sha,
                broker_leaf,
            })
        }

        fn registration(&self) -> Result<Registration> {
            let root = Directory::open(&self.root)?;
            Ok(Registration {
                display_name: "Yomikura".into(),
                publisher: "yomikura".into(),
                version: VERSION.into(),
                main_binary: APP.into(),
                install_location: format!("\"{}\"", root.path().display()),
                vendor_install_location: root.path().display().to_string(),
                display_icon: format!("\"{}\"", root.path().join(APP).display()),
                uninstall_command: broker::command_at(&self.state, &root, &self.broker_sha)?,
            })
        }

        fn seed(&self, db: &Catalog, root: &Directory) -> Result<()> {
            let app = crate::fingerprint(root, APP)?.unwrap();
            let worker = crate::fingerprint(root, UNINSTALL)?.unwrap();
            let operation = begin(
                db,
                OperationKind::Install,
                root.path().to_str().unwrap(),
                &[
                    ("root", &root.identity()?),
                    ("version", VERSION),
                    ("app", &app),
                    ("uninstaller", &worker),
                    ("incoming-app", digest(&app)),
                    ("incoming-uninstaller", digest(&worker)),
                    ("launcher", &self.broker_sha),
                ],
            )?;
            for step in ["app", "uninstaller", "registration"] {
                db.intent(&operation, step)?;
                db.mark_verified(&operation, step)?;
            }
            db.finish(&operation, Outcome::Complete)?;
            Ok(())
        }

        fn start_broker(&self) -> std::io::Result<Child> {
            Command::new(self.state.join(&self.broker_leaf))
                .args(["--exact", "p0_bridge::tests::fixture_process", "--ignored"])
                .env("YOMIKURA_P0_BRIDGE_FIXTURE", &self.state)
                .env("YOMIKURA_P0_BRIDGE_FIXTURE_ROLE", "broker")
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for name in [
                APP,
                UNINSTALL,
                "app-original",
                crate::legacy_bridge::LEGACY_UNINSTALLER,
            ] {
                let _ = fs::remove_file(self.root.join(name));
            }
            for name in [
                &self.broker_leaf,
                WORKER,
                BROKER_READY,
                WORKER_READY,
                RELEASE,
                "broker-original",
                "catalog.sqlite3",
                "maintenance.lock",
            ] {
                let _ = fs::remove_file(self.state.join(name));
            }
            let _ = fs::remove_dir(&self.root);
            let _ = fs::remove_dir(&self.state);
            let _ = fs::remove_dir(self.state.parent().unwrap());
        }
    }

    #[test]
    fn origin_requires_exact_current_receipt_images_and_registration() -> Result<()> {
        let fixture = Fixture::new(false)?;
        let root = Directory::open(&fixture.root)?;
        let state = Directory::open(&fixture.state)?;
        let db = Catalog::open(state.path())?;
        let verify = || {
            P0Origin::acquire_with_registration(&root, &state, &db, || {
                Ok(fixture.registration().unwrap())
            })
        };
        assert!(verify().is_err());
        fixture.seed(&db, &root)?;
        let foreign = Fixture::new(false)?;
        let foreign_db = Catalog::open(&foreign.state)?;
        fixture.seed(&foreign_db, &root)?;
        assert!(
            P0Origin::acquire_with_registration(&root, &state, &foreign_db, || {
                Ok(fixture.registration().unwrap())
            })
            .is_err(),
            "receipt copied into a different catalog object"
        );
        let pending = begin(
            &db,
            OperationKind::Update,
            root.path().to_str().unwrap(),
            &[],
        )?;
        assert!(verify().is_err(), "unresolved P0 operation");
        db.finish(&pending, Outcome::Failed)?;
        let origin = verify()?;
        let broker_receipt = origin.broker.receipt().to_owned();
        assert_eq!(origin.root_identity, root.identity()?);
        assert!(origin.retained_public.is_none());
        drop(origin);
        let unexpected = fixture.root.join(crate::legacy_bridge::LEGACY_UNINSTALLER);
        fs::write(&unexpected, b"foreign user file")?;
        assert!(verify().is_err(), "unrecognized additional launch path");
        assert_eq!(fs::read(&unexpected)?, b"foreign user file");
        fs::remove_file(unexpected)?;
        assert!(P0Origin::acquire_with_registration(&root, &state, &db, || {
            let mut registry = fixture.registration().unwrap();
            registry.uninstall_command.push_str(" /S");
            Ok(registry)
        })
        .is_err());
        let mut first = true;
        assert!(P0Origin::acquire_with_registration(&root, &state, &db, || {
            let mut registry = fixture.registration().unwrap();
            if !std::mem::take(&mut first) {
                registry.version = "changed".into();
            }
            Ok(registry)
        })
        .is_err());

        fs::rename(fixture.root.join(APP), fixture.root.join("app-original"))?;
        fs::copy(fixture.root.join("app-original"), fixture.root.join(APP))?;
        assert!(verify().is_err(), "byte-identical app replacement");

        let path = fixture.state.join(&fixture.broker_leaf);
        fs::rename(&path, fixture.state.join("broker-original"))?;
        fs::copy(fixture.state.join("broker-original"), &path)?;
        assert!(
            BrokerFence::reacquire(&state, &broker_receipt).is_err(),
            "byte-identical broker replacement"
        );
        Ok(())
    }

    fn wait_until(mut check: impl FnMut() -> bool) -> std::io::Result<()> {
        let deadline = Instant::now() + Duration::from_secs(10);
        while !check() {
            if Instant::now() >= deadline {
                return Err(std::io::ErrorKind::TimedOut.into());
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        Ok(())
    }

    struct RunningBroker<'a> {
        child: Child,
        state: &'a Path,
    }

    impl Drop for RunningBroker<'_> {
        fn drop(&mut self) {
            // A failed assertion still releases both test processes through
            // their ordinary protocol. Never terminate a process here.
            let _ = fs::write(self.state.join(RELEASE), b"");
            drop(self.child.stdin.take());
            let _ = self.child.wait();
        }
    }

    #[test]
    fn broker_pause_and_detached_worker_prevent_cutover() -> Result<()> {
        let fixture = Fixture::new(true)?;
        let state = Directory::open(&fixture.state)?;
        drop(Catalog::open(state.path())?);
        let mut paused = RunningBroker {
            child: fixture.start_broker()?,
            state: &fixture.state,
        };
        wait_until(|| fixture.state.join(BROKER_READY).exists())?;
        let lease = Catalog::open_existing(state.path())?;
        assert!(BrokerFence::pin(&state, &fixture.broker_sha, None).is_err());
        assert!(paused.child.try_wait()?.is_none());
        assert!(!fixture.state.join(WORKER_READY).exists());
        drop(lease);

        drop(paused.child.stdin.take());
        assert!(paused.child.wait()?.success());
        wait_until(|| fixture.state.join(WORKER_READY).exists())?;
        let lease = Catalog::open_existing(state.path())?;
        let fence = BrokerFence::pin(&state, &fixture.broker_sha, None)?;
        assert!(fence.require_idle_removal().is_err());
        assert!(
            Command::new(fixture.state.join(&fixture.broker_leaf))
                .arg("--list")
                .output()
                .is_err(),
            "a new exact broker cannot start under the fence"
        );
        fs::write(fixture.state.join(RELEASE), b"")?;
        wait_until(|| fence.require_idle_removal().is_ok())?;
        drop(fence);
        drop(lease);
        assert!(Command::new(fixture.state.join(&fixture.broker_leaf))
            .arg("--list")
            .output()?
            .status
            .success());
        Ok(())
    }

    #[test]
    #[ignore = "subprocess entry point"]
    fn fixture_process() -> Result<()> {
        let state = PathBuf::from(std::env::var_os("YOMIKURA_P0_BRIDGE_FIXTURE").unwrap());
        match std::env::var("YOMIKURA_P0_BRIDGE_FIXTURE_ROLE")?.as_str() {
            "broker" => {
                drop(Catalog::open_existing(&state)?);
                fs::write(state.join(BROKER_READY), b"")?;
                std::io::copy(&mut std::io::stdin().lock(), &mut std::io::sink())?;
                Command::new(state.join(WORKER))
                    .args(["--exact", "p0_bridge::tests::fixture_process", "--ignored"])
                    .env("YOMIKURA_P0_BRIDGE_FIXTURE_ROLE", "worker")
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()?;
            }
            "worker" => {
                fs::write(state.join(WORKER_READY), b"")?;
                wait_until(|| state.join(RELEASE).exists())?;
            }
            _ => return Err(blocked("Unknown P0 fixture process role.")),
        }
        Ok(())
    }
}
