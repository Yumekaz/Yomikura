//! Synchronous registered uninstall. The controller lives beside the retained
//! lifecycle catalog so Windows can remove the installed NSIS worker.
use super::{
    bind_pending, blocked, catalog, fingerprint, matches_file, matches_registration, required,
    windows, Directory, OperationKind, Result, APP, UNINSTALL,
};
use std::fs::File;
use std::io::{self, Seek};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

pub const PAYLOAD: &str = "yomikura-uninstall-launcher.exe";

pub fn directory() -> Result<PathBuf> {
    Ok(windows::appdata(false)?
        .join("app.yomikura")
        .join("lifecycle"))
}

pub(super) fn launcher_leaf(hash: &str) -> Result<String> {
    if hash.len() != 64
        || !hash
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(blocked("The verified uninstall controller is unavailable."));
    }
    Ok(format!("uninstall-{hash}.exe"))
}

pub fn command(root: &Directory, hash: &str) -> Result<String> {
    command_at(&directory()?, root, hash)
}

pub(super) fn command_at(state: &Path, root: &Directory, hash: &str) -> Result<String> {
    Ok(format!(
        "\"{}\" run-uninstaller \"{}\"",
        state.join(launcher_leaf(hash)?).display(),
        root.path().display()
    ))
}

fn direct_command(root: &Directory) -> String {
    format!("\"{}\"", root.path().join(UNINSTALL).display())
}

pub fn receipt_command(root: &Directory, hash: Option<&str>) -> Result<String> {
    match hash {
        Some(hash) => command(root, hash),
        None => Ok(direct_command(root)),
    }
}

fn scratch_leaf(prefix: &str) -> Result<String> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
    Ok(format!("{prefix}-{}-{now}.exe", std::process::id()))
}

// Exclusive creation and identity/digest validation before the temporary file
// can become a launcher or be executed. Cleanup never follows a changed file.
fn stage(
    state: &Directory,
    prefix: &str,
    source: &mut File,
    hash: &str,
) -> Result<(String, String)> {
    let leaf = scratch_leaf(prefix)?;
    let mut target = state.create_file(&leaf)?;
    let identity = super::file_identity(&target)?;
    let result = (|| -> Result<String> {
        source.rewind()?;
        io::copy(source, &mut target)?;
        target.sync_all()?;
        if windows::sha256(&mut target)? != hash {
            return Err(blocked(
                "The staged uninstall file did not match its verified bytes.",
            ));
        }
        Ok(format!("{identity}:{hash}"))
    })();
    drop(target);
    match result {
        Ok(fingerprint) => Ok((leaf, fingerprint)),
        Err(error) => {
            let _ = state.remove_file_if(&leaf, |file| Ok(super::file_identity(file)? == identity));
            Err(error)
        }
    }
}

pub fn published(state: &Directory, hash: &str) -> Result<bool> {
    Ok(fingerprint(state, &launcher_leaf(hash)?)?
        .as_deref()
        .map(super::digest)
        == Some(hash))
}

pub fn publish(state: &Directory, input: &Directory, hash: &str) -> Result<()> {
    let leaf = launcher_leaf(hash)?;
    if let Some(existing) = fingerprint(state, &leaf)? {
        return if super::digest(&existing) == hash {
            Ok(())
        } else {
            Err(blocked(
                "An unexpected uninstall controller was kept. Setup cannot replace it.",
            ))
        };
    }
    let mut source = input.open_file(PAYLOAD)?;
    let (staged, proof) = stage(state, "launcher-staging", &mut source, hash)?;
    match state.rename_file_if(&staged, &leaf, |file| matches_file(file, &proof)) {
        Ok(true) => Ok(()),
        result => {
            let _ = state.remove_file_if(&staged, |file| matches_file(file, &proof));
            result?;
            Err(blocked(
                "Setup could not publish the verified uninstall controller.",
            ))
        }
    }
}

fn modes(flags: &[String]) -> Result<Vec<&'static str>> {
    flags
        .iter()
        .map(|flag| match flag.as_str() {
            "/S" => Ok("/S"),
            "/P" => Ok("/P"),
            "/UPDATE" => Ok("/UPDATE"),
            _ => Err(blocked(
                "Use Uninstall from Windows Settings, or use /S, /P or /UPDATE.",
            )),
        })
        .collect()
}

pub fn run(path: &Path, flags: &[String]) -> Result<i32> {
    let flags = modes(flags)?;
    let (state, db) = catalog()?;
    let root = Directory::open(path)?;
    let locator = root
        .path()
        .to_str()
        .ok_or_else(|| blocked("Invalid installation path."))?;
    let (receipt, pending) = match bind_pending(&db, &root)? {
        Some(op) if op.kind == OperationKind::Uninstall => (op, true),
        Some(_) => {
            return Err(blocked(
                "Finish the pending Setup operation before uninstalling.",
            ))
        }
        None => (
            db.latest_complete_install(locator)?.ok_or_else(|| {
                blocked("No verified installation receipt. Run Setup to repair the registration.")
            })?,
            false,
        ),
    };
    let hash = required(&db, &receipt, "launcher")?;
    let launcher = launcher_leaf(&hash)?;
    let actual = std::env::current_exe()?;
    if !actual
        .as_os_str()
        .eq_ignore_ascii_case(state.path().join(&launcher).as_os_str())
        || fingerprint(&state, &launcher)?
            .as_deref()
            .map(super::digest)
            != Some(hash.as_str())
        || required(&db, &receipt, "root")? != root.identity()?
        || ((!pending || windows::uninstall_string("UninstallString")?.is_some())
            && !matches_registration(&root, APP, &command(&root, &hash)?)?)
    {
        return Err(blocked(
            "The uninstall controller or registration does not match Yomikura's verified receipt.",
        ));
    }

    let proof = required(&db, &receipt, "uninstaller")?;
    let mut original = match root.open_file(UNINSTALL) {
        Ok(file) => file,
        Err(error) if pending && error.kind() == io::ErrorKind::NotFound => {
            super::complete_removal(&db, &root, &receipt)?;
            return Ok(0);
        }
        Err(error) => return Err(error.into()),
    };
    if !matches_file(&mut original, &proof)? {
        return Err(blocked(
            "The installed uninstaller differs from its receipt. It was kept.",
        ));
    }
    let (worker, worker_proof) = stage(
        &state,
        "uninstall-worker",
        &mut original,
        super::digest(&proof),
    )?;
    drop(original);
    drop(db); // The worker acquires the same maintenance lease.
    let result = (|| -> Result<i32> {
        let mut pin = state.open_file(&worker)?;
        if !matches_file(&mut pin, &worker_proof)? {
            return Err(blocked(
                "The temporary uninstall program changed before launch.",
            ));
        }
        let mut child = Command::new(state.path().join(&worker));
        child.current_dir(state.path());
        child.args(flags);
        child.arg(format!("/BROKER={hash}"));
        // NSIS requires its internal directory argument to be final and unquoted.
        // The pinned root is an ordinary validated Windows path.
        child.raw_arg(format!("_?={locator}"));
        let status = child.status()?;
        let code = status.code().unwrap_or(2);
        if code == 0 {
            let (_control, db) = catalog()?;
            super::verify_registration_removed(windows::uninstall_string)?;
            let completed = db.latest_complete_uninstall(locator)?;
            if bind_pending(&db, &root)?.is_some()
                || fingerprint(&root, APP)?.is_some()
                || fingerprint(&root, UNINSTALL)?.is_some()
                || completed
                    .as_ref()
                    .map(|op| required(&db, op, "root"))
                    .transpose()?
                    .as_deref()
                    != Some(root.identity()?.as_str())
            {
                return Err(blocked(
                    "Removal is incomplete. Retry with the same verified uninstall controller.",
                ));
            }
        }
        Ok(code)
    })();
    // The only cleanup outside the install directory is our exact temporary copy.
    let _ = state.remove_file_if(&worker, |file| matches_file(file, &worker_proof));
    result
}
