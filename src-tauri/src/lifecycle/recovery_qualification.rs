//! Read-only recovery bootstrap qualification in the disposable Q3 reader.
//! Only this build can seed the fixture. The shell controller and admitted
//! worker record evidence outside the catalog and never replay a bridge.

use super::{
    begin, blocked,
    bridge_recovery::{self, WorkerSource, PAYLOAD, VERB},
    file_identity, generation_journal,
    recovery_context::RecoveryContext,
    recovery_worker::{self, RecoveryChild, RecoveryGrant},
    windows, Catalog, Directory, OperationKind, Result, APP,
};
use std::ffi::OsString;
use std::fs;
use std::io::{self, Write};
use std::os::windows::ffi::OsStringExt;
use std::path::Path;
use std::time::Duration;

const FIXTURE: &str = r"C:\Users\Q3Reader\P1M3RecoveryQualification";
const LOCAL: &str = r"C:\Users\Q3Reader\AppData\Local";
const PROGRAMS: &str = r"C:\Users\Q3Reader\AppData\Roaming\Microsoft\Windows\Start Menu\Programs";
const STARTED: &str = "recovery-started.json";
const WORKER: &str = "recovery-worker.json";
const COMPLETE: &str = "recovery-controller.json";

#[link(name = "kernel32")]
extern "system" {
    fn GetComputerNameW(buffer: *mut u16, capacity: *mut u32) -> i32;
    fn ProcessIdToSessionId(pid: u32, session: *mut u32) -> i32;
    fn WTSGetActiveConsoleSessionId() -> u32;
}

#[link(name = "advapi32")]
extern "system" {
    fn GetUserNameW(buffer: *mut u16, capacity: *mut u32) -> i32;
}

fn windows_name(
    call: unsafe extern "system" fn(*mut u16, *mut u32) -> i32,
) -> io::Result<OsString> {
    let mut buffer = [0; 257];
    let mut capacity = buffer.len() as u32;
    if unsafe { call(buffer.as_mut_ptr(), &mut capacity) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let end = buffer
        .iter()
        .position(|&unit| unit == 0)
        .ok_or_else(|| io::Error::other("Unterminated Windows account or machine name."))?;
    Ok(OsString::from_wide(&buffer[..end]))
}

fn guest_session() -> Result<u32> {
    let mut session = 0;
    if unsafe { ProcessIdToSessionId(std::process::id(), &mut session) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    if !windows_name(GetComputerNameW)?.eq_ignore_ascii_case("YOMIKURA-Q3")
        || !windows_name(GetUserNameW)?.eq_ignore_ascii_case("Q3Reader")
        || session == 0
        || session != unsafe { WTSGetActiveConsoleSessionId() }
        || !windows::appdata(false)?
            .as_os_str()
            .eq_ignore_ascii_case(LOCAL)
        || !bridge_recovery::qualification_shortcut()?
            .parent()
            .is_some_and(|path| path.as_os_str().eq_ignore_ascii_case(PROGRAMS))
    {
        return Err(blocked(
            "Recovery qualification requires the disposable Q3Reader console session.",
        ));
    }
    Ok(session)
}

fn absent(path: &Path) -> Result<()> {
    match fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
        Ok(_) => Err(blocked(
            "Recovery qualification found an existing object and stopped.",
        )),
    }
}

fn seed(fixture: &Directory, hash: &str) -> Result<()> {
    let mut input = fixture.open_child("seed")?.open_file(PAYLOAD)?;
    let source = fixture.open_child("seed")?;
    if !std::env::current_exe()?
        .as_os_str()
        .eq_ignore_ascii_case(source.path().join(PAYLOAD).as_os_str())
        || !source.contains_only(PAYLOAD)?
        || windows::sha256(&mut input)? != hash
    {
        return Err(blocked(
            "Use the exact staged recovery qualification executable.",
        ));
    }
    absent(&bridge_recovery::qualification_shortcut()?)?;
    let local = Directory::open(Path::new(LOCAL))?;
    // Exclusive names at both topologies. An established state directory or
    // shortcut is outside the fixture's authority and is never adopted.
    absent(&local.path().join("app.yomikura"))?;
    let install = fixture.create_child("install")?;
    let appdata = local.create_child("app.yomikura")?;
    let state = appdata.create_child("lifecycle")?;
    let db = Catalog::open(state.path())?;
    let root_identity = install.identity()?;
    let target = install
        .path()
        .to_str()
        .ok_or_else(|| blocked("Invalid qualification root."))?;
    let operation = begin(
        &db,
        OperationKind::Update,
        target,
        &[
            ("root", &root_identity),
            ("recovery-qualification-root", &root_identity),
        ],
    )?;
    generation_journal::save(
        &db,
        &operation,
        "flat-image-plan",
        &format!("{root_identity}|read-only-recovery-qualification"),
    )?;
    bridge_recovery::publish(
        &db,
        &operation,
        &state,
        &install,
        Some(WorkerSource {
            directory: &source,
            sha256: hash,
            size: input.metadata()?.len(),
        }),
    )?;
    println!(
        "Published synthetic pending bridge operation {}.",
        operation.id
    );
    Ok(())
}

fn existing_context(fixture: &Directory) -> Result<RecoveryContext> {
    let install = fixture.open_child("install")?;
    absent(&fixture.path().join("seed"))?;
    absent(&install.path().join(APP))?;
    let context = RecoveryContext::open()?
        .ok_or_else(|| blocked("The expected recovery operation is no longer pending."))?;
    context.require_qualification(&install)?;
    Ok(context)
}

fn record(fixture: &Directory, name: &str, body: &str) -> Result<()> {
    let staged = format!("{name}.staged");
    let mut file = fixture.create_file(&staged)?;
    let identity = file_identity(&file)?;
    file.write_all(body.as_bytes())?;
    file.sync_all()?;
    drop(file);
    if !fixture.rename_file_if(&staged, name, |file| Ok(file_identity(file)? == identity))? {
        return Err(blocked("A recovery evidence filename is already in use."));
    }
    Ok(())
}

fn controller(fixture: &Directory, session: u32) -> Result<()> {
    // Acquire an exclusive fixture marker before any child attempt. The
    // installed variant has no entry that could begin a second attempt.
    let singleton = fixture.create_file("recovery-dispatched")?;
    let context = existing_context(fixture)?;
    let operation = context.operation_id();
    let recovery = context.recovery_entry()?;
    recovery.check_invoked_path()?;
    // This single-purpose synchronous controller never issues any other
    // process creation while the private allowlist is active.
    let mut child = unsafe { RecoveryChild::create(&recovery)? };
    let (controller_pid, controller_creation) = recovery_worker::qualification_identity()?;
    let (worker_pid, worker_creation) = child.identity();
    let context_json = format!("\"operation\":{operation},\"session\":{session},\"controllerPid\":{controller_pid},\"controllerCreation\":\"{controller_creation}\",\"workerPid\":{worker_pid},\"workerCreation\":\"{worker_creation}\"");
    record(fixture, STARTED, &format!("{{{context_json}}}"))?;
    drop(recovery);
    drop(context); // The worker must reopen existing catalog after the grant.
    child.grant_qualification()?;
    let status = child.wait(Duration::from_secs(25))?;
    if status != Some(0) {
        return Err(blocked(format!(
            "The recovery worker completion is {status:?}."
        )));
    }
    record(
        fixture,
        COMPLETE,
        &format!("{{{context_json},\"workerExit\":0}}"),
    )?;
    drop(singleton);
    Ok(())
}

fn worker(fixture: &Directory, session: u32, args: &[String]) -> Result<()> {
    // This dedicated process knows no other owners of the private inherited
    // handles. It exits on refusal before opening any lifecycle state.
    let grant = unsafe { RecoveryGrant::receive(args)? };
    let context = existing_context(fixture)?;
    let recovery = context.recovery_entry()?;
    let admitted = grant.bind(&recovery)?;
    let (_, _, _, operation) = admitted.recovery().worker_pins();
    let (pid, creation) = recovery_worker::qualification_identity()?;
    record(fixture, WORKER, &format!("{{\"operation\":{operation},\"session\":{session},\"workerPid\":{pid},\"workerCreation\":\"{creation}\",\"bound\":true}}"))
}

fn run(args: &[String]) -> Result<()> {
    let session = guest_session()?;
    let fixture = Directory::open(Path::new(FIXTURE))?;
    match args {
        [verb, hash] if verb == "publish-recovery-fixture" => seed(&fixture, hash),
        [verb] if verb == VERB => controller(&fixture, session),
        [mode, ..] if mode == recovery_worker::MODE => worker(&fixture, session, args),
        _ => Err(blocked("Unsupported recovery qualification request.")),
    }
}

pub(super) fn dispatch(args: &[String]) -> i32 {
    match run(args) {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("Recovery qualification refused: {error}");
            // Script diagnostics only. A refused worker claim or non-guest
            // invocation has no authority even to create evidence files.
            if matches!(args, [verb] if verb == VERB) && guest_session().is_ok() {
                if let Ok(fixture) = Directory::open(Path::new(FIXTURE)) {
                    let _ = record(
                        &fixture,
                        "recovery-controller-error.txt",
                        &error.to_string(),
                    );
                }
            }
            2
        }
    }
}
