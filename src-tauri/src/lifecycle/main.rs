#![cfg(windows)]
#![cfg_attr(yomi_gui_launcher, windows_subsystem = "windows")]
#![cfg_attr(yomi_recovery_qualification, allow(dead_code))]

mod broker;
#[allow(dead_code)]
mod bridge_images;
#[allow(dead_code)]
mod bridge_recovery;
#[allow(dead_code)]
mod recovery_context;
#[cfg(yomi_recovery_qualification)]
mod recovery_qualification;
#[allow(dead_code)]
mod recovery_worker;
mod catalog;
// P1-M2 foundations have no production entry point until the M3 bridge.
#[allow(dead_code)]
mod generation_directories;
#[allow(dead_code)]
mod generation_journal;
#[allow(dead_code)]
mod generation_stage;
#[allow(dead_code)]
mod launch_admission;
#[allow(dead_code)]
mod launcher_target;
#[allow(dead_code)]
mod legacy_bridge;
#[allow(dead_code)]
mod legacy_processes;
mod paths;
#[allow(dead_code)]
mod p0_bridge;
mod policy;
#[allow(dead_code)]
mod probe_parent;
#[allow(dead_code)]
mod trial_receipt;
mod windows;

use catalog::{Catalog, Operation, OperationKind, Outcome};
use paths::{file_identity, validate_destination, Directory};
use policy::{permits, Action, Resource};
use std::io::{self, Write};
use std::path::Path;

// Two independent installed-package runs recorded this hash for the public x64 v1.0.25.
const LEGACY_APP: &str = "f74a0f2e90aeeb61e9c80773b38b4603c9b9585ff49977b3d259b2713397fc4a";
// Keep the Cargo binary name used by the publicly installed v1.0.25 builds.
const APP: &str = "app.exe";
const UNINSTALL: &str = "yomikura-uninstall.exe";

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn blocked(message: impl Into<String>) -> Box<dyn std::error::Error> {
    io::Error::other(message.into()).into()
}

fn fingerprint(root: &Directory, name: &str) -> Result<Option<String>> {
    match root.open_file(name) {
        Ok(mut file) => Ok(Some(format!(
            "{}:{}",
            file_identity(&file)?,
            windows::sha256(&mut file)?
        ))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

fn digest(value: &str) -> &str {
    value.rsplit_once(':').map_or("", |(_, hash)| hash)
}

fn matches_file(file: &mut std::fs::File, expected: &str) -> io::Result<bool> {
    Ok(format!("{}:{}", file_identity(file)?, windows::sha256(file)?) == expected)
}

fn domain(kind: OperationKind, target: &str, key: &str) -> String {
    format!("Yomikura/P0/{kind:?}/{key}/{target}")
}

fn evidence(db: &Catalog, operation: &Operation, key: &str) -> Result<Option<String>> {
    let value = db.evidence(operation, key)?;
    Ok(value
        .map(|value| {
            windows::open_evidence(&value, &domain(operation.kind, &operation.target, key))
        })
        .transpose()?)
}

fn begin(
    db: &Catalog,
    kind: OperationKind,
    target: &str,
    values: &[(&str, &str)],
) -> Result<Operation> {
    let sealed = values
        .iter()
        .map(|(key, value)| {
            windows::seal_evidence(value, &domain(kind, target, key)).map(|proof| (*key, proof))
        })
        .collect::<io::Result<Vec<_>>>()?;
    let entries: Vec<_> = sealed
        .iter()
        .map(|(key, proof)| (*key, proof.as_str()))
        .collect();
    Ok(db.begin_with_evidence(kind, target, &entries)?)
}

fn required(db: &Catalog, operation: &Operation, key: &str) -> Result<String> {
    evidence(db, operation, key)?.ok_or_else(|| {
        blocked("The maintenance record is incomplete. No uncertain files were removed.")
    })
}

fn matches_registration(root: &Directory, exe: &str, expected_remove: &str) -> Result<bool> {
    let (Some(location), Some(icon), Some(remove)) = (
        windows::uninstall_string("InstallLocation")?,
        windows::uninstall_string("DisplayIcon")?,
        windows::uninstall_string("UninstallString")?,
    ) else {
        return Ok(false);
    };
    let registration = Directory::open(Path::new(location.trim_matches('"')))?;
    if registration.identity()? != root.identity()? {
        return Ok(false);
    }
    // Older Tauri writes the icon as a quoted application path, optionally with icon index 0.
    let icon = icon.strip_suffix(",0").unwrap_or(&icon);
    let expected_icon = registration.path().join(exe);
    Ok(Path::new(icon.trim_matches('"')) == expected_icon && remove == expected_remove)
}

fn check_registered_destination(path: &Path) -> Result<()> {
    if let Some(registration) = windows::uninstall_string("InstallLocation")? {
        let locator = Path::new(registration.trim_matches('"'));
        let registered = Directory::open(locator)?;
        let requested = Directory::open(path)?;
        if registered.identity()? != requested.identity()? {
            return Err(blocked("Yomikura is already registered in a different folder. Use its original installation folder."));
        }
    }
    Ok(())
}

fn policy_check(action: Action) -> Result<()> {
    if !permits(action, Resource::PackageFile) {
        return Err(blocked(
            "This operation is unavailable in the current lifecycle policy.",
        ));
    }
    Ok(())
}

fn preflight(path: &Path, bytes: u64) -> Result<()> {
    check_registered_destination(path)?;
    protect_data_paths(path, &legacy_observations()?)?;
    let required = bytes
        .checked_add(16 * 1024 * 1024)
        .ok_or_else(|| blocked("Invalid installer size."))?;
    if validate_destination(path)? < required {
        return Err(blocked(
            "There is not enough available disk space for a verified in-place install.",
        ));
    }
    Ok(())
}

fn catalog() -> Result<(Directory, Catalog)> {
    let state = Directory::open_or_create(
        &windows::appdata(false)?
            .join("app.yomikura")
            .join("lifecycle"),
    )?;
    let db = Catalog::open(state.path())?;
    Ok((state, db))
}

fn legacy_observations() -> Result<Vec<String>> {
    let mut records = Vec::new();
    for roaming in [true, false] {
        let state = windows::appdata(roaming)?.join("app.yomikura");
        let root = match Directory::open(&state) {
            Ok(root) => root,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        };
        let mut file = match root.open_file("managed-storage-path.txt") {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        };
        use std::io::Read;
        let mut bytes = Vec::new();
        std::io::Read::by_ref(&mut file)
            .take(256 * 1024 + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() > 256 * 1024 {
            return Err(blocked(
                "The previous library list is too large. Its contents were preserved.",
            ));
        }
        if let Ok(record) = String::from_utf8(bytes) {
            records.push(record.trim_start_matches('\u{FEFF}').to_owned());
        }
    }
    Ok(records)
}

fn path_prefix(parent: &Path, child: &Path) -> bool {
    let normalize = |path: &Path| {
        path.to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_uppercase()
    };
    let parent = normalize(parent);
    let child = normalize(child);
    !parent.is_empty()
        && (parent == child
            || child
                .strip_prefix(&parent)
                .is_some_and(|rest| rest.starts_with('\\')))
}

fn protect_data_paths(path: &Path, observations: &[String]) -> Result<()> {
    for known in [windows::appdata(false)?, windows::appdata(true)?] {
        let protected = known.join("app.yomikura");
        if path_prefix(&protected, path) || path_prefix(path, &protected) {
            return Err(blocked(
                "Choose an installation folder outside YomikuraÃ¢â‚¬â„¢s application data.",
            ));
        }
    }
    for record in observations.iter().flat_map(|record| record.lines()) {
        let record = record.trim();
        let locator = Path::new(record.strip_prefix(r"\\?\").unwrap_or(record));
        if locator.is_absolute() && path_prefix(locator, path) {
            return Err(blocked(
                "The installation directory is inside a previously registered reader library.",
            ));
        }
    }
    Ok(())
}

fn bind_pending(db: &Catalog, path: &Directory) -> Result<Option<Operation>> {
    let mut pending = db.pending()?;
    if pending.len() > 1 {
        return Err(blocked("Multiple operations need recovery."));
    }
    let Some(op) = pending.pop() else {
        return Ok(None);
    };
    if op.target != path.path().to_string_lossy()
        || required(db, &op, "root")? != path.identity()?
    {
        return Err(blocked(
            "An earlier operation must be recovered in its original installation folder.",
        ));
    }
    Ok(Some(op))
}

// The destination slot and the staging/backup names are all children of a pinned
// installation root. Use no-replace rename. Recovery identifies the same object,
// not just a file with a matching name or content at a stale path.
fn publish(
    db: &Catalog,
    op: &Operation,
    path: &Directory,
    source: &Directory,
    leaf: &str,
    key: &str,
    incoming: &str,
    original: &str,
) -> Result<()> {
    let backup = format!(".yomikura-p0-{}-{key}.previous", op.id);
    let draft_key = format!("{key}-draft");
    let (staged, draft_id, draft) = match evidence(db, op, &draft_key)? {
        Some(value) => {
            let (name, id) = value
                .split_once('|')
                .ok_or_else(|| blocked("The staged file record could not be read."))?;
            if !name.starts_with(&format!(".yomikura-p0-{}-{key}-", op.id))
                || !name.ends_with(".pending")
            {
                return Err(blocked("The staged file record is invalid."));
            }
            (name.to_owned(), id.to_owned(), None)
        }
        None => {
            // A crash between creation and the ID checkpoint may leave an
            // unknown empty file. Retry at a different name; never remove it.
            let suffix = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_nanos();
            let name = format!(".yomikura-p0-{}-{key}-{suffix}.pending", op.id);
            db.intent(op, key)?;
            let file = path.create_file(&name)?;
            let id = file_identity(&file)?;
            let record = windows::seal_evidence(
                &format!("{name}|{id}"),
                &domain(op.kind, &op.target, &draft_key),
            )?;
            db.set_evidence(op, &draft_key, &record)?;
            (name, id, Some(file))
        }
    };
    let candidate = match evidence(db, op, key)? {
        Some(value) if digest(&value) == digest(incoming) => value,
        Some(_) => {
            return Err(blocked(
                "Retry with the identical installer to complete the pending operation.",
            ))
        }
        None => {
            db.intent(op, key)?;
            let mut input = source.open_file(leaf)?;
            if !matches_file(&mut input, incoming)? {
                return Err(blocked(
                    "The staged installer payload changed before copying.",
                ));
            }
            use std::io::Seek;
            input.rewind()?;
            let mut output = match draft {
                Some(file) => file,
                None => {
                    path.rewrite_file_if(&staged, |file| Ok(file_identity(file)? == draft_id))?
                }
            };
            std::io::copy(&mut input, &mut output)?;
            output.flush()?;
            output.sync_all()?;
            let value = format!(
                "{}:{}",
                file_identity(&output)?,
                windows::sha256(&mut output)?
            );
            if digest(&value) != digest(incoming) {
                return Err(blocked(
                    "The staged application file did not match the installer payload.",
                ));
            }
            db.set_evidence(
                op,
                key,
                &windows::seal_evidence(&value, &domain(op.kind, &op.target, key))?,
            )?;
            value
        }
    };

    if fingerprint(path, leaf)?.as_deref() != Some(&candidate) {
        if let Some(existing) = fingerprint(path, leaf)? {
            if existing != original
                || !path.rename_file_if(leaf, &backup, |file| matches_file(file, original))?
            {
                return Err(blocked("The installed file has changed or is locked. Close Yomikura and retry the same installer."));
            }
        }
        if !original.is_empty() && fingerprint(path, &backup)?.as_deref() != Some(original) {
            return Err(blocked(
                "The original application file could not be verified for recovery.",
            ));
        }
        if !path.rename_file_if(&staged, leaf, |file| matches_file(file, &candidate))? {
            return Err(blocked(
                "The verified staged file is unavailable. Retry with the same installer.",
            ));
        }
    }
    if fingerprint(path, leaf)?.as_deref() != Some(&candidate) {
        return Err(blocked("The replacement file could not be verified."));
    }
    db.mark_verified(op, key)?;
    Ok(())
}

// A known running or locked app is a precondition failure. Check before
// reserving the durable operation so a refused attempt does not block other
// maintenance. The per-file mutation still revalidates its own open handle.
fn require_app_idle(root: &Directory) -> Result<()> {
    if fingerprint(root, APP)?.is_some() {
        windows::require_app_closed(&root.path().join(APP))?;
        drop(root.open_file_for_mutation(APP)?);
    }
    Ok(())
}

fn is_public_legacy(root: &Directory, current: &str) -> Result<bool> {
    Ok(digest(current) == LEGACY_APP
        && windows::uninstall_string("DisplayVersion")?.as_deref() == Some("1.0.25")
        && matches_registration(
            root,
            APP,
            &format!(r#""{}""#, root.path().join("uninstall.exe").display()),
        )?)
}

fn verified_app_replacement(current: &str, receipt: &str, legacy_registration: bool) -> bool {
    current.is_empty()
        || current == receipt
        || (legacy_registration && digest(current) == LEGACY_APP)
}

fn install(path: &Path, staging: &Path, version: &str, expected_app_hash: &str) -> Result<()> {
    policy_check(Action::Install)?;
    let input = Directory::open(staging)?;
    let app = fingerprint(&input, APP)?
        .ok_or_else(|| blocked("Missing staged application executable."))?;
    if expected_app_hash.len() != 64 || digest(&app) != expected_app_hash {
        return Err(blocked(
            "The staged application does not match the packaged SHA-256.",
        ));
    }
    let uninstaller =
        fingerprint(&input, UNINSTALL)?.ok_or_else(|| blocked("Missing staged uninstaller."))?;
    let launcher = fingerprint(&input, broker::PAYLOAD)?
        .ok_or_else(|| blocked("Missing staged uninstall controller."))?;
    check_registered_destination(path)?;
    if validate_destination(path)?
        < input.open_file(APP)?.metadata()?.len() + input.open_file(UNINSTALL)?.metadata()?.len()
    {
        return Err(blocked(
            "There is not enough space to stage the installer files.",
        ));
    }
    let observations = legacy_observations()?;
    protect_data_paths(path, &observations)?;
    let (state, db) = catalog()?;
    let path = Directory::open_or_create(path)?;
    if let Some(op) = bind_pending(&db, &path)? {
        if op.kind == OperationKind::Uninstall
            && windows::uninstall_string("UninstallString")?.is_none()
            && fingerprint(&path, APP)?.is_none()
            && fingerprint(&path, UNINSTALL)?.is_none()
        {
            complete_removal(&db, &path, &op)?;
        }
    }
    require_app_idle(&path)?;
    let op = match bind_pending(&db, &path)? {
        Some(op) if matches!(op.kind, OperationKind::Install | OperationKind::Update) => op,
        Some(_) => {
            return Err(blocked(
                "Finish the pending removal before installing Yomikura.",
            ))
        }
        None => {
            let current = fingerprint(&path, APP)?.unwrap_or_default();
            let current_uninstaller = fingerprint(&path, UNINSTALL)?.unwrap_or_default();
            let target = path
                .path()
                .to_str()
                .ok_or_else(|| blocked("Windows could not represent the install directory."))?;
            let prior = db.latest_complete_install(target)?;
            let public_legacy = is_public_legacy(&path, &current)?;
            let (kind, expected_app, expected_uninstaller) = if let Some(prior) = prior {
                if required(&db, &prior, "root")? != path.identity()?
                    || !verified_app_replacement(
                        &current,
                        &required(&db, &prior, "app")?,
                        public_legacy,
                    )
                    || (!current_uninstaller.is_empty()
                        && current_uninstaller != required(&db, &prior, "uninstaller")?)
                    || (!public_legacy
                        && windows::uninstall_string("UninstallString")?.is_some()
                        && !matches_registration(
                            &path,
                            APP,
                            &broker::receipt_command(
                                &path,
                                evidence(&db, &prior, "launcher")?.as_deref(),
                            )?,
                        )?)
                {
                    return Err(blocked(
                        "The registered application files no longer match their lifecycle receipt.",
                    ));
                }
                (OperationKind::Update, current, current_uninstaller)
            } else if public_legacy && current_uninstaller.is_empty() {
                (OperationKind::Update, current, current_uninstaller)
            } else if current.is_empty()
                && current_uninstaller.is_empty()
                && (path.is_empty()?
                    || db
                        .latest_complete_uninstall(target)?
                        .map(|op| required(&db, &op, "root"))
                        .transpose()?
                        .as_deref()
                        == Some(path.identity()?.as_str()))
            {
                (OperationKind::Install, current, current_uninstaller)
            } else {
                return Err(blocked(
                    "Choose an empty folder, or upgrade a verified Yomikura installation in place.",
                ));
            };
            for record in observations {
                db.record_legacy_observations(&record)?;
            }
            let op = begin(
                &db,
                kind,
                target,
                &[
                    ("root", &path.identity()?),
                    ("version", version),
                    ("incoming-app", digest(&app)),
                    ("incoming-uninstaller", digest(&uninstaller)),
                    ("launcher", digest(&launcher)),
                    ("previous-app", &expected_app),
                    ("previous-uninstaller", &expected_uninstaller),
                ],
            )?;
            op
        }
    };
    policy_check(if op.kind == OperationKind::Update {
        Action::Update
    } else {
        Action::Install
    })?;
    if required(&db, &op, "version")? != version
        || required(&db, &op, "incoming-app")? != digest(&app)
        || required(&db, &op, "incoming-uninstaller")? != digest(&uninstaller)
        || required(&db, &op, "launcher")? != digest(&launcher)
    {
        return Err(blocked(
            "Resume the existing operation with its original installer.",
        ));
    }
    broker::publish(&state, &input, digest(&launcher))?;
    db.intent(&op, "registration")?;
    publish(
        &db,
        &op,
        &path,
        &input,
        UNINSTALL,
        "uninstaller",
        &uninstaller,
        &required(&db, &op, "previous-uninstaller")?,
    )?;
    publish(
        &db,
        &op,
        &path,
        &input,
        APP,
        "app",
        &app,
        &required(&db, &op, "previous-app")?,
    )?;
    println!("{}", digest(&launcher));
    Ok(())
}

fn finish_install(path: &Path, version: &str) -> Result<()> {
    let (state, db) = catalog()?;
    let path = Directory::open(path)?;
    let op = bind_pending(&db, &path)?
        .ok_or_else(|| blocked("No installation is awaiting registration."))?;
    let launcher = required(&db, &op, "launcher")?;
    if !matches!(op.kind, OperationKind::Install | OperationKind::Update)
        || !broker::published(&state, &launcher)?
        || required(&db, &op, "version")? != version
        || windows::uninstall_string("DisplayVersion")?.as_deref() != Some(version)
        || !matches_registration(&path, APP, &broker::command(&path, &launcher)?)?
        || fingerprint(&path, APP)?.as_deref() != Some(required(&db, &op, "app")?.as_str())
        || fingerprint(&path, UNINSTALL)?.as_deref()
            != Some(required(&db, &op, "uninstaller")?.as_str())
    {
        return Err(blocked("Windows registration or installed files could not be verified. Retry the same installer."));
    }
    db.intent(&op, "registration")?;
    db.mark_verified(&op, "registration")?;
    db.finish(&op, Outcome::Complete)?;
    Ok(())
}

fn remove_verified(path: &Directory, leaf: &str, expected: &str) -> Result<()> {
    if let Some(current) = fingerprint(path, leaf)? {
        if current != expected || !path.remove_file_if(leaf, |file| matches_file(file, expected))? {
            return Err(blocked(
                "An application file was replaced or could not be removed. It was retained.",
            ));
        }
    }
    if fingerprint(path, leaf)?.is_some() {
        return Err(blocked(
            "An application file is still present. Close Yomikura and retry.",
        ));
    }
    Ok(())
}

fn uninstall(path: &Path, finish: bool) -> Result<()> {
    policy_check(Action::Uninstall)?;
    let (_state, db) = catalog()?;
    let path = Directory::open(path)?;
    let target = path
        .path()
        .to_str()
        .ok_or_else(|| blocked("Windows could not represent the install directory."))?;
    if !finish {
        require_app_idle(&path)?;
    }
    let op = match bind_pending(&db, &path)? {
        Some(op) if op.kind == OperationKind::Uninstall => op,
        Some(_) => {
            return Err(blocked(
                "Recover the pending install before uninstalling Yomikura.",
            ))
        }
        None if finish => return Err(blocked("No uninstallation is awaiting completion.")),
        None => {
            let receipt = db.latest_complete_install(target)?.ok_or_else(|| blocked("No verified installation receipt. Repair by reinstalling before removing the application."))?;
            let app = required(&db, &receipt, "app")?;
            let uninstaller = required(&db, &receipt, "uninstaller")?;
            if required(&db, &receipt, "root")? != path.identity()?
                || !matches_registration(
                    &path,
                    APP,
                    &broker::receipt_command(
                        &path,
                        evidence(&db, &receipt, "launcher")?.as_deref(),
                    )?,
                )?
                || fingerprint(&path, APP)?
                    .as_deref()
                    .is_some_and(|value| value != app)
                || fingerprint(&path, UNINSTALL)?.as_deref() != Some(uninstaller.as_str())
            {
                return Err(blocked(
                    "The current install folder or files no longer match their receipt.",
                ));
            }
            let launcher = evidence(&db, &receipt, "launcher")?.unwrap_or_default();
            begin(
                &db,
                OperationKind::Uninstall,
                target,
                &[
                    ("root", &path.identity()?),
                    ("app", &app),
                    ("uninstaller", &uninstaller),
                    ("launcher", &launcher),
                ],
            )?
        }
    };
    if !finish && windows::uninstall_string("UninstallString")?.is_some() {
        let launcher = evidence(&db, &op, "launcher")?;
        if !matches_registration(
            &path,
            APP,
            &broker::receipt_command(&path, launcher.as_deref().filter(|hash| !hash.is_empty()))?,
        )? {
            return Err(blocked(
                "The Windows uninstall command changed. The installation was kept.",
            ));
        }
    }
    if finish {
        complete_removal(&db, &path, &op)?;
    } else {
        db.intent(&op, "remove-app")?;
        remove_verified(&path, APP, &required(&db, &op, "app")?)?;
        db.mark_verified(&op, "remove-app")?;
    }
    Ok(())
}

fn verify_registration_removed(
    mut read: impl FnMut(&str) -> io::Result<Option<String>>,
) -> Result<()> {
    for field in [
        "UninstallString",
        "DisplayName",
        "DisplayIcon",
        "InstallLocation",
    ] {
        if read(field)?.is_some() {
            return Err(blocked(
                "Windows registration is incomplete. The uninstaller was retained for retry.",
            ));
        }
    }
    Ok(())
}

fn complete_removal(db: &Catalog, path: &Directory, op: &Operation) -> Result<()> {
    verify_registration_removed(windows::uninstall_string)?;
    if fingerprint(path, APP)?.is_some() {
        return Err(blocked(
            "The application file still exists. Retry application removal.",
        ));
    }
    // Rerunning this step after losing power is safe when the verified
    // executable and its registration are already absent.
    required(db, op, "app")?;
    db.intent(op, "remove-app")?;
    db.mark_verified(op, "remove-app")?;
    db.intent(op, "remove-uninstaller")?;
    remove_verified(path, UNINSTALL, &required(db, op, "uninstaller")?)?;
    db.mark_verified(op, "remove-uninstaller")?;
    db.finish(op, Outcome::Complete)?;
    Ok(())
}

fn run(args: &[String]) -> Result<()> {
    match args {
        [command, path, app, size] if command == "preflight" && app.eq_ignore_ascii_case(APP) => {
            preflight(Path::new(path), size.parse()?)
        }
        [command, path, source, app, version, hash]
            if command == "install" && app.eq_ignore_ascii_case(APP) =>
        {
            install(Path::new(path), Path::new(source), version, hash)
        }
        [command, path, app, version]
            if command == "finish-install" && app.eq_ignore_ascii_case(APP) =>
        {
            finish_install(Path::new(path), version)
        }
        [command, path, app]
            if matches!(command.as_str(), "uninstall" | "finish-uninstall")
                && app.eq_ignore_ascii_case(APP) =>
        {
            uninstall(Path::new(path), command == "finish-uninstall")
        }
        _ => Err(blocked("Unsupported Yomikura maintenance request.")),
    }
}

fn main() {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    #[cfg(yomi_recovery_qualification)]
    std::process::exit(recovery_qualification::dispatch(&args));
    #[cfg(not(yomi_recovery_qualification))]
    maintenance_main(&args);
}

#[cfg(not(yomi_recovery_qualification))]
fn maintenance_main(args: &[String]) {
    if args
        .first()
        .is_some_and(|command| command == "run-uninstaller")
    {
        let result = match args {
            [_, path, flags @ ..] => broker::run(Path::new(path), flags),
            _ => Err(blocked("Run the verified Windows uninstall command again.")),
        };
        std::process::exit(match result {
            Ok(code) => code,
            Err(error) => {
                eprintln!("{error}");
                if args.len() == 2 {
                    windows::uninstall_error(&error.to_string());
                }
                2
            }
        });
    }
    if let [command, name] = args {
        if command == "emit-app-digest" {
            // This build-only command provides text to MakeNSIS. It never
            // writes or deletes a file and does not open the lifecycle catalog.
            match std::fs::File::open(name).and_then(|mut file| windows::sha256(&mut file)) {
                Ok(hash) => {
                    println!("!define YOMI_APP_DIGEST \"{hash}\"");
                    return;
                }
                Err(error) => {
                    eprintln!("{error}");
                    std::process::exit(2);
                }
            }
        }
    }
    match run(args) {
        Ok(()) if args.first().is_some_and(|command| command == "install") => (),
        Ok(()) => println!("Verified."),
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Result<Self> {
            let base = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir);
            let serial = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_nanos();
            let root = base.join(format!(
                "yomikura-lifecycle-fixture-{}-{serial}",
                std::process::id()
            ));
            fs::create_dir(&root)?;
            Ok(Self(root))
        }

        fn dir(&self, name: &str) -> Result<Directory> {
            Ok(Directory::open_or_create(&self.0.join(name))?)
        }
    }

    // Drop only the fresh, flat fixture tree created by these tests. Windows
    // handles are scoped to the operation and close before Fixture drops.
    impl Drop for Fixture {
        fn drop(&mut self) {
            for dir in ["source", "destination", "lifecycle"] {
                let child = self.0.join(dir);
                if let Ok(entries) = fs::read_dir(&child) {
                    for entry in entries.flatten() {
                        let _ = fs::remove_file(entry.path());
                    }
                    let _ = fs::remove_dir(child);
                }
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn destination_below_an_ordinary_file_is_refused_without_touching_it() -> Result<()> {
        let fixture = Fixture::new()?;
        let source = fixture.dir("source")?;
        let ancestor = source.path().join("ordinary file.txt");
        fs::write(&ancestor, b"protected fixture")?;
        assert!(validate_destination(&ancestor.join("Yomikura")).is_err());
        assert_eq!(fs::read(&ancestor)?, b"protected fixture");
        Ok(())
    }

    #[test]
    fn published_launcher_is_immutable_and_receipt_compatible() -> Result<()> {
        let fixture = Fixture::new()?;
        let source = fixture.dir("source")?;
        let control = fixture.dir("lifecycle")?;
        fs::write(source.path().join(broker::PAYLOAD), b"verified controller")?;
        let authored = fingerprint(&source, broker::PAYLOAD)?.unwrap();
        let hash = digest(&authored);
        broker::publish(&control, &source, hash)?;
        let leaf = format!("uninstall-{hash}.exe");
        assert!(broker::published(&control, hash)?);
        let published = fingerprint(&control, &leaf)?.unwrap();
        assert_eq!(digest(&published), hash);
        broker::publish(&control, &source, hash)?;
        assert_eq!(
            fingerprint(&control, &leaf)?.as_deref(),
            Some(published.as_str())
        );
        fs::write(control.path().join(&leaf), b"unrelated replacement")?;
        assert!(!broker::published(&control, hash)?);
        assert!(broker::publish(&control, &source, hash).is_err());
        assert_eq!(
            fs::read(control.path().join(&leaf))?,
            b"unrelated replacement"
        );
        Ok(())
    }

    #[test]
    fn retained_old_install_and_disposable_reader_bytes_survive_retries() -> Result<()> {
        let fixture = Fixture::new()?;
        let source = fixture.dir("source")?;
        let dest = fixture.dir("destination")?;
        let lifecycle = fixture.dir("lifecycle")?;
        fs::write(source.path().join(APP), b"candidate executable")?;
        fs::write(dest.path().join(APP), b"previous application")?;
        fs::write(dest.path().join("uninstall.exe"), b"legacy uninstaller")?;
        fs::write(dest.path().join("user.library"), b"protected reader bytes")?;
        let previous = fingerprint(&dest, APP)?.unwrap();
        let incoming = fingerprint(&source, APP)?.unwrap();
        let target = dest.path().to_str().unwrap();
        let id;
        {
            let db = Catalog::open(lifecycle.path())?;
            let op = begin(
                &db,
                OperationKind::Update,
                target,
                &[("root", &dest.identity()?)],
            )?;
            id = op.id;
            let draft = format!(".yomikura-p0-{id}-app-1.pending");
            db.intent(&op, "app")?;
            let mut partial = dest.create_file(&draft)?;
            let proof = windows::seal_evidence(
                &format!("{draft}|{}", file_identity(&partial)?),
                &domain(op.kind, target, "app-draft"),
            )?;
            db.set_evidence(&op, "app-draft", &proof)?;
            partial.write_all(b"interrupted prefix")?;
            partial.sync_all()?;
        }
        {
            let db = Catalog::open(lifecycle.path())?;
            let op = bind_pending(&db, &dest)?.unwrap();
            assert_eq!(id, op.id);
            // A locked/mapped executable cannot authorize publication over it.
            let locked = dest.open_file(APP)?;
            assert!(publish(&db, &op, &dest, &source, APP, "app", &incoming, &previous).is_err());
            drop(locked);
            publish(&db, &op, &dest, &source, APP, "app", &incoming, &previous)?;
            publish(&db, &op, &dest, &source, APP, "app", &incoming, &previous)?;
            let receipt = required(&db, &op, "app")?;
            assert_eq!(fingerprint(&dest, APP)?.as_deref(), Some(receipt.as_str()));
            remove_verified(&dest, APP, &receipt)?;
            remove_verified(&dest, APP, &receipt)?;
            assert_eq!(
                fs::read(dest.path().join(format!(".yomikura-p0-{id}-app.previous")))?,
                b"previous application"
            );
        }
        assert_eq!(
            fs::read(dest.path().join("uninstall.exe"))?,
            b"legacy uninstaller"
        );
        assert_eq!(
            fs::read(dest.path().join("user.library"))?,
            b"protected reader bytes"
        );
        Ok(())
    }

    #[test]
    fn replacement_with_identical_bytes_is_still_an_unknown_object() -> Result<()> {
        let fixture = Fixture::new()?;
        let dest = fixture.dir("destination")?;
        fs::write(dest.path().join(APP), b"original payload")?;
        let receipt = fingerprint(&dest, APP)?.unwrap();
        let old = dest.path().join("orig.exe");
        fs::rename(dest.path().join(APP), &old)?;
        fs::write(dest.path().join(APP), b"original payload")?;
        assert!(remove_verified(&dest, APP, &receipt).is_err());
        assert_eq!(fs::read(dest.path().join(APP))?, b"original payload");
        Ok(())
    }

    #[test]
    fn official_legacy_reinstall_can_recover_an_existing_receipt() {
        let old = format!("verified-identity:{LEGACY_APP}");
        assert!(verified_app_replacement(&old, "previous receipt", true));
        assert!(!verified_app_replacement(&old, "previous receipt", false));
        assert!(!verified_app_replacement(
            "other file:other hash",
            "previous receipt",
            true
        ));
        assert!(verified_app_replacement("recorded", "recorded", false));
    }

    #[test]
    fn removal_requires_the_whole_visible_registration_to_be_gone() {
        for remaining in [
            "UninstallString",
            "DisplayName",
            "DisplayIcon",
            "InstallLocation",
        ] {
            assert!(verify_registration_removed(|field| Ok(
                (field == remaining).then(|| "retained".into())
            ))
            .is_err());
        }
        assert!(verify_registration_removed(|_| Err(io::Error::from(
            io::ErrorKind::PermissionDenied
        )))
        .is_err());
        assert!(verify_registration_removed(|_| Ok(None)).is_ok());
    }

    #[test]
    fn protected_paths_match_complete_components() {
        assert!(path_prefix(
            Path::new(r"C:\Users\Reader"),
            Path::new(r"c:/users/reader/library")
        ));
        assert!(!path_prefix(
            Path::new(r"C:\Users\Reader"),
            Path::new(r"c:/users/readers/library")
        ));
    }
}

#[cfg(test)]
mod qualification {
    use super::*;
    use std::ffi::OsString;
    use std::fs;
    use std::io::{BufRead, BufReader, Write};
    use std::path::{Path, PathBuf};
    use std::process::{Child, Command, Stdio};

    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Result<Self> {
            let dir = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir);
            let id = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_nanos();
            let dir = dir.join(format!(
                "yomikura-qualification-{}-{id}",
                std::process::id()
            ));
            fs::create_dir(&dir)?;
            Ok(Self(dir))
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            for entry in fs::read_dir(&self.0).into_iter().flatten().flatten() {
                let _ = fs::remove_file(entry.path());
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    struct Worker(Child);
    impl Worker {
        fn run(binary: &Path, mode: &str, root: &Path) -> Result<Self> {
            let child = Command::new(binary)
                .args([
                    "--exact",
                    "qualification::child_fixture",
                    "--ignored",
                    "--nocapture",
                ])
                .env("YOMIKURA_QUALIFICATION_CHILD", mode)
                .env("YOMIKURA_QUALIFICATION_ROOT", OsString::from(root))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()?;
            let mut worker = Self(child);
            let output = BufReader::new(worker.0.stdout.take().unwrap());
            for line in output.lines() {
                if line?.contains("LIFECYCLE-FIXTURE-READY") {
                    return Ok(worker);
                }
            }
            Err(blocked(
                "The disposable qualification process exited before becoming ready.",
            ))
        }
    }

    impl Drop for Worker {
        fn drop(&mut self) {
            if matches!(self.0.try_wait(), Ok(None)) {
                let _ = self.0.kill();
            }
            let _ = self.0.wait();
        }
    }

    #[test]
    #[ignore = "started only by the qualification tests as a disposable subprocess"]
    fn child_fixture() -> Result<()> {
        let mode = std::env::var("YOMIKURA_QUALIFICATION_CHILD").unwrap_or_default();
        if mode == "journal" {
            let root = PathBuf::from(std::env::var_os("YOMIKURA_QUALIFICATION_ROOT").unwrap());
            let pinned = Directory::open(&root)?;
            if !root.file_name().is_some_and(|name| {
                name.to_string_lossy()
                    .starts_with("yomikura-qualification-")
            }) {
                return Err(blocked(
                    "Refusing to run outside the qualification fixture.",
                ));
            }
            let db = Catalog::open(pinned.path())?;
            let op = begin(
                &db,
                OperationKind::Install,
                "fixture-only",
                &[("root", &pinned.identity()?)],
            )?;
            db.intent(&op, "publish-app")?;
            let mut file = pinned.create_file("candidate.pending")?;
            file.write_all(b"interrupted copy")?;
            file.sync_all()?;
            println!("LIFECYCLE-FIXTURE-READY");
            let _ = std::io::stdin().read_line(&mut String::new());
        } else if mode == "hold" {
            println!("LIFECYCLE-FIXTURE-READY");
            let _ = std::io::stdin().read_line(&mut String::new());
        }
        Ok(())
    }

    fn protected_hash(root: &Directory) -> Result<String> {
        Ok(windows::sha256(&mut root.open_file("preserve.txt")?)?)
    }

    #[test]
    fn a_running_flat_image_blocks_the_bridge_without_stopping_it() -> Result<()> {
        use super::launch_admission::{FlatImage, FlatLaunchExclusion};

        let scratch = Scratch::new()?;
        let path = scratch.0.join(APP);
        fs::copy(std::env::current_exe()?, &path)?;
        let root = Directory::open(&scratch.0)?;
        let mut file = root.open_file(APP)?;
        let identity = file_identity(&file)?;
        let digest = windows::sha256(&mut file)?;
        drop(file);

        let mut worker = Worker::run(&path, "hold", root.path())?;
        assert!(
            FlatLaunchExclusion::acquire(&root, FlatImage::Application, &identity, &digest)
                .is_err()
        );
        assert!(worker.0.try_wait()?.is_none());
        drop(worker);
        let held = FlatLaunchExclusion::acquire(&root, FlatImage::Application, &identity, &digest)?;
        drop(held);
        assert_eq!(file_identity(&root.open_file(APP)?)?, identity);
        Ok(())
    }

    #[test]
    fn real_process_exit_leaves_recoverable_journal_and_releases_lease() -> Result<()> {
        let scratch = Scratch::new()?;
        let root = Directory::open(&scratch.0)?;
        fs::write(
            root.path().join("preserve.txt"),
            b"yomikura protected fixture\n",
        )?;
        let before = protected_hash(&root)?;
        let mut worker = Worker::run(&std::env::current_exe()?, "journal", root.path())?;
        assert!(
            Catalog::open(root.path()).is_err(),
            "a concurrent process acquired the Catalog"
        );
        worker.0.kill()?;
        let status = worker.0.wait()?;
        assert!(!status.success());
        let db = Catalog::open(root.path())?;
        let op = db
            .pending()?
            .pop()
            .expect("the durable operation survived real process termination");
        assert_eq!(required(&db, &op, "root")?, root.identity()?);
        assert!(
            db.intent(&op, "publish-app")?,
            "an incomplete write was not verified"
        );
        assert_eq!(
            fs::read(root.path().join("candidate.pending"))?,
            b"interrupted copy"
        );
        let after = protected_hash(&root)?;
        assert_eq!(before, after);
        println!("journal interruption hash before={before} after={after}");
        Ok(())
    }

    #[test]
    fn scoped_busy_check_leaves_unrelated_process_and_protected_bytes_untouched() -> Result<()> {
        let scratch = Scratch::new()?;
        let root = Directory::open(&scratch.0)?;
        fs::write(
            root.path().join("preserve.txt"),
            b"yomikura protected fixture\n",
        )?;
        let before = protected_hash(&root)?;
        fs::copy(std::env::current_exe()?, root.path().join(APP))?;
        fs::copy(std::env::current_exe()?, root.path().join("unrelated.exe"))?;
        let mut unrelated = Worker::run(&root.path().join("unrelated.exe"), "hold", root.path())?;
        require_app_idle(&root)?;
        let mut running = Worker::run(&root.path().join(APP), "hold", root.path())?;
        assert!(
            require_app_idle(&root).is_err(),
            "installer accepted an in-use app executable"
        );
        assert!(
            running.0.try_wait()?.is_none(),
            "preflight terminated the app"
        );
        assert!(
            unrelated.0.try_wait()?.is_none(),
            "preflight terminated an unrelated process"
        );
        drop(running);
        require_app_idle(&root)?;
        assert!(unrelated.0.try_wait()?.is_none());
        let after = protected_hash(&root)?;
        assert_eq!(before, after);
        println!("process preflight hash before={before} after={after}");
        Ok(())
    }
}
