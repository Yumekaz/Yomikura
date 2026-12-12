use super::*;
use crate::{paths::Directory, recovery_worker::CreateProcessW, windows};
use std::ffi::OsStr;
use std::fs::OpenOptions;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;
use std::process::Command;

#[repr(C)]
struct StartupInfoEx {
    size: u32,
    reserved: usize,
    desktop: usize,
    title: usize,
    geometry: [u32; 8],
    show_window: u16,
    reserved_length: u16,
    reserved_data: usize,
    standard: [usize; 3],
    attributes: *mut c_void,
}

#[derive(Default)]
#[repr(C)]
struct ProcessInfo {
    process: RawHandle,
    thread: RawHandle,
    process_id: u32,
    thread_id: u32,
}

#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(address: *const c_void) -> *mut c_void;
}

#[link(name = "userenv")]
extern "system" {
    fn CreateAppContainerProfile(
        name: *const u16,
        display: *const u16,
        description: *const u16,
        capabilities: *const c_void,
        count: u32,
        sid: *mut *mut c_void,
    ) -> i32;
}

#[link(name = "advapi32")]
extern "system" {
    fn ConvertSidToStringSidW(sid: *const c_void, value: *mut *mut u16) -> i32;
}

fn wide(value: impl AsRef<OsStr>) -> Vec<u16> {
    value.as_ref().encode_wide().chain([0]).collect()
}

fn profile(parent: &ProbeParent, nonce: &str) -> io::Result<String> {
    let label = wide(format!("Yomikura.StartupProbe.{nonce}"));
    let mut sid = null_mut();
    let status = unsafe {
        CreateAppContainerProfile(
            label.as_ptr(),
            label.as_ptr(),
            label.as_ptr(),
            null(),
            0,
            &mut sid,
        )
    };
    if status < 0 || sid.is_null() {
        return Err(io::Error::other(format!("Create profile: 0x{status:08x}")));
    }
    let sid = AppContainerSid(sid);
    if unsafe { EqualSid(sid.0, parent.app_container_sid()) } == 0 {
        return Err(refused("The fresh fixture profile has the wrong SID."));
    }
    let mut value = null_mut();
    win32(unsafe { ConvertSidToStringSidW(sid.0, &mut value) })?;
    let mut length = 0;
    // Windows owns a null-terminated SID string, freed here even on invalid UTF-16.
    unsafe {
        while *value.add(length) != 0 {
            length += 1;
        }
        let text = String::from_utf16(std::slice::from_raw_parts(value, length));
        LocalFree(value.cast());
        text.map_err(io::Error::other)
    }
}

fn acl(path: &Path, arguments: &[&str]) -> io::Result<()> {
    let status = Command::new(r"C:\Windows\System32\icacls.exe")
        .arg(path)
        .args(arguments)
        .status()?;
    if !status.success() {
        return Err(io::Error::other(format!("Fixture ACL command: {status}")));
    }
    Ok(())
}

fn spawn(
    image: &Path,
    scratch: &Path,
    attributes: *mut c_void,
    tail: &str,
    inherit: bool,
) -> io::Result<(OwnedHandle, OwnedHandle)> {
    let mut argv = wide(format!("\"{}\" {tail}", image.display()));
    let application = wide(image);
    let directory = wide(scratch);
    let mut environment = Vec::new();
    for (key, value) in [
        ("LOCALAPPDATA", scratch),
        ("SystemRoot", Path::new(r"C:\Windows")),
        ("TEMP", scratch),
        ("TMP", scratch),
        ("WINDIR", Path::new(r"C:\Windows")),
    ] {
        environment.extend(key.encode_utf16());
        environment.push(b'=' as u16);
        environment.extend(wide(value));
    }
    environment.push(0);
    // STARTUPINFOEXW is zero except for cb and the parent transport's
    // attribute list. In particular there are no inherited stdio handles.
    let mut startup: StartupInfoEx = unsafe { std::mem::zeroed() };
    startup.size = size_of::<StartupInfoEx>() as u32;
    startup.attributes = attributes;
    let mut info = ProcessInfo::default();
    win32(unsafe {
        CreateProcessW(
            application.as_ptr(),
            argv.as_mut_ptr(),
            null(),
            null(),
            i32::from(inherit),
            0x0008_0000 | 0x0400 | 4, // extended startup, Unicode environment, suspended
            environment.as_ptr().cast(),
            directory.as_ptr(),
            (&startup as *const StartupInfoEx).cast(),
            (&mut info as *mut ProcessInfo).cast(),
        )
    })?;
    Ok((new_handle(info.process)?, new_handle(info.thread)?))
}

#[test]
#[ignore = "explicit isolated Q3Reader guest fixture, with externally verified probe bytes"]
fn exact_zero_capability_lpac_probe() -> io::Result<()> {
    if std::env::var("COMPUTERNAME").as_deref() != Ok("YOMIKURA-Q3")
        || std::env::var("USERNAME").as_deref() != Ok("Q3Reader")
    {
        return Err(refused("Run only in the disposable standard-reader guest."));
    }
    let fixture = Directory::open(Path::new(r"C:\Users\Q3Reader\P1M3Probe"))?;
    let mut input = fixture.open_file("probe.exe")?;
    let expected = std::env::var("YOMIKURA_M3_PROBE_SHA").map_err(io::Error::other)?;
    if windows::sha256(&mut input)? != expected {
        return Err(refused("The exact probe fixture hash differs."));
    }
    windows::require_probe_webview_policy_clear()?;
    let parent = ProbeParent::new()?;
    let nonce: String = parent.nonce().iter().map(|b| format!("{b:02x}")).collect();
    let run = fixture.create_child(&format!("trial-{nonce}"))?;
    let scratch = run.create_child("profile")?;
    let mut image = run.create_file("probe.exe")?;
    std::io::Seek::rewind(&mut input)?;
    io::copy(&mut input, &mut image)?;
    image.sync_all()?;
    drop(image);
    let sid = profile(&parent, &nonce)?;
    acl(run.path(), &["/grant:r", &format!("*{sid}:(RX)")])?;
    acl(
        &run.path().join("probe.exe"),
        &["/grant:r", &format!("*{sid}:(RX)")],
    )?;
    acl(
        scratch.path(),
        &["/grant:r", &format!("*{sid}:(OI)(CI)(M)")],
    )?;
    acl(scratch.path(), &["/setintegritylevel", "(OI)(CI)L"])?;
    let mut image = run.open_file("probe.exe")?;
    if windows::sha256(&mut image)? != expected || !scratch.is_empty()? {
        return Err(refused("The staged fixture changed before creation."));
    }
    let pinned_path = if std::env::var("YOMIKURA_M3_PROBE_DOS_PATH").as_deref() == Ok("1") {
        // Compare Win32 path handling under identical sandbox attributes.
        if Directory::open(run.path())?.identity()? != run.identity()? {
            return Err(refused("The fixture drive mapping changed."));
        }
        run.path().join("probe.exe")
    } else {
        run.volume_path()?.join("probe.exe")
    };
    let scratch_pin = OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(3)
        .custom_flags(0x0220_0000) // backup semantics, open reparse point
        .open(scratch.volume_path()?)?;
    eprintln!("fixture: exact pinned image, fresh profile, creating LPAC");
    let mut attempt = unsafe {
        parent.create_suspended(&scratch_pin, |attributes, tail| {
            eprintln!("fixture: entering CreateProcessW");
            spawn(&pinned_path, scratch.path(), attributes, tail, true)
                .map_err(|error| io::Error::other(format!("CreateProcessW: {error}")))
        })
    }?;
    // This snapshot-scoped diagnostic has no production catalog or mutation.
    // Retain the exact process handles through observation.
    eprintln!("fixture: child {:?}", attempt.child()?);
    match attempt.observe() {
        Ok(result) => {
            eprintln!("fixture: browser {:?}; clean job drain", result.browser());
            Ok(())
        }
        Err(error) => {
            let mut exit = 0;
            win32(unsafe { GetExitCodeProcess(attempt.child.as_raw_handle(), &mut exit) })?;
            eprintln!(
                "fixture: observation error {error}; child exit {exit}; drained {}",
                attempt.is_drained()?
            );
            Err(error)
        }
    }
}

const TOKEN_DUPLICATE: u32 = 2;
const TOKEN_IS_APP_CONTAINER: u32 = 29;
const MAXIMUM_ALLOWED: u32 = 0x0200_0000;

#[link(name = "advapi32")]
extern "system" {
    fn DuplicateTokenEx(
        existing: RawHandle,
        desired: u32,
        attributes: *const c_void,
        level: u32,
        token_type: u32,
        output: *mut RawHandle,
    ) -> i32;
    fn ConvertStringSecurityDescriptorToSecurityDescriptorW(
        sddl: *const u16,
        revision: u32,
        descriptor: *mut *mut c_void,
        bytes: *mut u32,
    ) -> i32;
    fn AccessCheck(
        descriptor: *const c_void,
        token: RawHandle,
        desired: u32,
        mapping: *const u32,
        privileges: *mut c_void,
        bytes: *mut u32,
        granted: *mut u32,
        allowed: *mut i32,
    ) -> i32;
}

fn query_effective_package_rights(
    process: RawHandle,
    expected_sid: *const c_void,
) -> io::Result<(bool, u32)> {
    let mut primary = null_mut();
    win32(unsafe { OpenProcessToken(process, TOKEN_QUERY | TOKEN_DUPLICATE, &mut primary) })?;
    let primary = new_handle(primary)?;
    let mut container = 0u32;
    token_info(&primary, TOKEN_IS_APP_CONTAINER, &mut container)?;
    if container != u32::from(!expected_sid.is_null()) {
        return Err(refused("Unexpected AppContainer state in ACL control."));
    }
    if container != 0 {
        let mut capabilities = [0usize; 4];
        token_info(&primary, TOKEN_CAPABILITIES, &mut capabilities)?;
        let mut package = [0usize; 16];
        token_info(&primary, TOKEN_APP_CONTAINER_SID, &mut package)?;
        if capabilities[0] as u32 != 0
            || package[0] == 0
            || unsafe { EqualSid(package[0] as *const c_void, expected_sid) } == 0
        {
            return Err(refused(
                "ACL control has unexpected package or capabilities.",
            ));
        }
    }
    let mut identity = null_mut();
    // SecurityIdentification permits identity checks on this handle only.
    win32(unsafe {
        DuplicateTokenEx(
            primary.as_raw_handle(),
            TOKEN_QUERY,
            null(),
            1,
            2,
            &mut identity,
        )
    })?;
    let identity = new_handle(identity)?;
    // Effective package ACL comparison. World supplies the ordinary part
    // of the access check. The package groups contribute different bits.
    let descriptor_text = wide("O:SYG:SYD:(A;;0x3;;;WD)(A;;0x1;;;AC)(A;;0x2;;;S-1-15-2-2)");
    let mut descriptor = null_mut();
    win32(unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            descriptor_text.as_ptr(),
            1,
            &mut descriptor,
            null_mut(),
        )
    })?;
    let mapping = [0u32; 4];
    let mut privileges = [0u64; 16];
    let mut bytes = size_of_val(&privileges) as u32;
    let mut granted = 0;
    let mut allowed = 0;
    let checked = win32(unsafe {
        AccessCheck(
            descriptor,
            identity.as_raw_handle(),
            MAXIMUM_ALLOWED,
            mapping.as_ptr(),
            privileges.as_mut_ptr().cast(),
            &mut bytes,
            &mut granted,
            &mut allowed,
        )
    });
    unsafe { LocalFree(descriptor) };
    checked?;
    Ok((allowed != 0, granted))
}

fn inert_control(
    parent: &ProbeParent,
    run: &Directory,
    scratch: &Directory,
    opt_out: bool,
) -> io::Result<(bool, u32)> {
    let jobs = [parent.job.as_raw_handle()];
    let security = SecurityCapabilities {
        app_container_sid: parent.sid.0,
        capabilities: null_mut(),
        count: 0,
        reserved: 0,
    };
    let policy = ALL_APPLICATION_PACKAGES_OPT_OUT;
    let mut list = Attributes::new(if opt_out { 3 } else { 2 })?;
    unsafe {
        list.set(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &security)?;
        list.set(PROC_THREAD_ATTRIBUTE_JOB_LIST, &jobs)?;
        if opt_out {
            list.set(
                PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY,
                &policy,
            )?;
        }
    }
    if Directory::open(run.path())?.identity()? != run.identity()? {
        return Err(refused("The fixture drive mapping changed."));
    }
    let (process, thread) = spawn(
        &run.path().join("inert.exe"),
        scratch.path(),
        list.as_ptr(),
        "",
        false,
    )?;
    let checked = query_effective_package_rights(process.as_raw_handle(), parent.sid.0);
    // The hash-pinned child contains only an exit. It can drain normally
    // even when the read-only diagnostic failed.
    if unsafe { ResumeThread(thread.as_raw_handle()) } != 1
        || unsafe { WaitForSingleObject(process.as_raw_handle(), 15_000) } != WAIT_OBJECT_0
        || parent.active_job_processes()? != 0
    {
        return Err(refused("The inert control did not drain normally."));
    }
    let mut code = u32::MAX;
    win32(unsafe { GetExitCodeProcess(process.as_raw_handle(), &mut code) })?;
    if code != 0 {
        return Err(io::Error::other(format!("Inert control exit {code:#x}")));
    }
    checked
}

#[test]
#[ignore = "explicit isolated Q3Reader guest, with independently verified inert executable"]
fn effective_lpac_acl_differential() -> io::Result<()> {
    if std::env::var("COMPUTERNAME").as_deref() != Ok("YOMIKURA-Q3")
        || std::env::var("USERNAME").as_deref() != Ok("Q3Reader")
    {
        return Err(refused("Run only in the disposable standard-reader guest."));
    }
    let fixture = Directory::open(Path::new(r"C:\Users\Q3Reader\P1M3Probe"))?;
    let mut input = fixture.open_file("inert.exe")?;
    let expected = std::env::var("YOMIKURA_M3_INERT_SHA").map_err(io::Error::other)?;
    if windows::sha256(&mut input)? != expected {
        return Err(refused("The exact inert payload hash differs."));
    }
    let parent = ProbeParent::new()?;
    let nonce: String = parent.nonce().iter().map(|b| format!("{b:02x}")).collect();
    let run = fixture.create_child(&format!("acl-{nonce}"))?;
    let scratch = run.create_child("profile")?;
    let mut image = run.create_file("inert.exe")?;
    std::io::Seek::rewind(&mut input)?;
    io::copy(&mut input, &mut image)?;
    image.sync_all()?;
    drop(image);
    let sid = profile(&parent, &nonce)?;
    acl(run.path(), &["/grant:r", &format!("*{sid}:(RX)")])?;
    acl(
        &run.path().join("inert.exe"),
        &["/grant:r", &format!("*{sid}:(RX)")],
    )?;
    acl(scratch.path(), &["/grant:r", &format!("*{sid}:(RX)")])?;
    let mut image = run.open_file("inert.exe")?;
    if windows::sha256(&mut image)? != expected {
        return Err(refused("The staged inert payload changed."));
    }

    let normal = query_effective_package_rights(unsafe { GetCurrentProcess() }, null())?;
    eprintln!("Ordinary user: {normal:?}");
    let app_container = inert_control(&parent, &run, &scratch, false)?;
    eprintln!("AppContainer: {app_container:?}");
    let lpac = inert_control(&parent, &run, &scratch, true)?;
    eprintln!("LPAC: {lpac:?}");
    assert_eq!(normal, (true, 3));
    assert_eq!(app_container, (true, 3));
    assert_eq!(lpac, (true, 2));
    Ok(())
}
