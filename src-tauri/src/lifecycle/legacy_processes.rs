//! Read-only census for the first, idle-only bridge from a stock Windows install.

use super::{legacy_bridge, paths, windows};
use std::ffi::{c_void, OsStr, OsString};
use std::io;
use std::mem::{size_of, size_of_val};
use std::os::windows::ffi::OsStringExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
use std::path::{Path, PathBuf};

const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x0000_1000;
const SYNCHRONIZE: u32 = 0x0010_0000;
const TOKEN_QUERY: u32 = 0x0000_0008;
const TOKEN_USER: u32 = 1;
const TOKEN_SESSION_ID: u32 = 12;
const ERROR_NO_MORE_FILES: i32 = 18;
const WAIT_OBJECT_0: u32 = 0;
const WAIT_TIMEOUT: u32 = 258;

#[derive(Clone, Copy, Default)]
#[repr(C)]
struct FileTime {
    low: u32,
    high: u32,
}

impl FileTime {
    fn ticks(self) -> u64 {
        (u64::from(self.high) << 32) | u64::from(self.low)
    }
}

#[repr(C)]
struct ProcessEntry {
    size: u32,
    usage: u32,
    pid: u32,
    default_heap: usize,
    module: u32,
    threads: u32,
    parent: u32,
    base_priority: i32,
    flags: u32,
    executable: [u16; 260],
}

#[link(name = "kernel32")]
extern "system" {
    fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> RawHandle;
    fn Process32FirstW(snapshot: RawHandle, entry: *mut ProcessEntry) -> i32;
    fn Process32NextW(snapshot: RawHandle, entry: *mut ProcessEntry) -> i32;
    fn GetCurrentProcess() -> RawHandle;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> RawHandle;
    fn GetProcessId(process: RawHandle) -> u32;
    fn ProcessIdToSessionId(pid: u32, session: *mut u32) -> i32;
    fn GetSystemTimePreciseAsFileTime(time: *mut FileTime);
    fn GetProcessTimes(
        process: RawHandle,
        creation: *mut FileTime,
        exit: *mut FileTime,
        kernel: *mut FileTime,
        user: *mut FileTime,
    ) -> i32;
    fn QueryFullProcessImageNameW(
        process: RawHandle,
        flags: u32,
        image: *mut u16,
        len: *mut u32,
    ) -> i32;
    fn WaitForSingleObject(handle: RawHandle, milliseconds: u32) -> u32;
}

#[link(name = "advapi32")]
extern "system" {
    fn OpenProcessToken(process: RawHandle, access: u32, token: *mut RawHandle) -> i32;
    fn GetTokenInformation(
        token: RawHandle,
        class: u32,
        information: *mut c_void,
        capacity: u32,
        returned: *mut u32,
    ) -> i32;
}

fn refused(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, message)
}

fn win32(result: i32) -> io::Result<()> {
    if result == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum CandidateKind {
    Java,
    Uninstaller,
    ReceiptBroker,
    ReceiptWorker,
}

fn candidate_kind(leaf: &OsStr) -> Option<CandidateKind> {
    if ["java.exe", "javaw.exe"]
        .iter()
        .any(|name| leaf.eq_ignore_ascii_case(name))
    {
        return Some(CandidateKind::Java);
    }
    let leaf = leaf.to_str()?.to_ascii_lowercase();
    if leaf == "un.exe"
        || leaf
            .strip_prefix("un_")
            .and_then(|name| name.strip_suffix(".exe"))
            .is_some_and(|suffix| {
                !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_alphanumeric())
            })
    {
        return Some(CandidateKind::Uninstaller);
    }
    if leaf
        .strip_prefix("uninstall-worker-")
        .and_then(|name| name.strip_suffix(".exe"))
        .and_then(|name| name.split_once('-'))
        .is_some_and(|(pid, nonce)| {
            !pid.is_empty()
                && pid.bytes().all(|b| b.is_ascii_digit())
                && !nonce.is_empty()
                && nonce.bytes().all(|b| b.is_ascii_digit())
        })
    {
        return Some(CandidateKind::ReceiptWorker);
    }
    None
}

struct Candidate {
    pid: u32,
    leaf: OsString,
    kind: CandidateKind,
}

struct Census {
    started: u64,
    candidates: Vec<Candidate>,
}

impl Census {
    fn capture() -> io::Result<Self> {
        Self::capture_matching(candidate_kind)
    }

    fn capture_matching(matching: impl Fn(&OsStr) -> Option<CandidateKind>) -> io::Result<Self> {
        let mut started = FileTime::default();
        unsafe { GetSystemTimePreciseAsFileTime(&mut started) };
        let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snapshot.is_null() || snapshot as isize == -1 {
            return Err(io::Error::last_os_error());
        }
        let snapshot = unsafe { OwnedHandle::from_raw_handle(snapshot) };
        let mut entry: ProcessEntry = unsafe { std::mem::zeroed() };
        entry.size = size_of::<ProcessEntry>() as u32;
        win32(unsafe { Process32FirstW(snapshot.as_raw_handle(), &mut entry) })?;

        let mut found_self = false;
        let mut candidates = Vec::new();
        loop {
            found_self |= entry.pid == std::process::id();
            let end = entry
                .executable
                .iter()
                .position(|&unit| unit == 0)
                .ok_or_else(|| refused("A Windows process name could not be read."))?;
            let leaf = OsString::from_wide(&entry.executable[..end]);
            if let Some(kind) = matching(&leaf) {
                candidates.push(Candidate {
                    pid: entry.pid,
                    leaf,
                    kind,
                });
            }
            if unsafe { Process32NextW(snapshot.as_raw_handle(), &mut entry) } == 0 {
                let error = io::Error::last_os_error();
                if error.raw_os_error() != Some(ERROR_NO_MORE_FILES) {
                    return Err(error);
                }
                break;
            }
        }
        if !found_self {
            return Err(refused("The Windows process snapshot was incomplete."));
        }
        Ok(Self {
            started: started.ticks(),
            candidates,
        })
    }
}

#[repr(C)]
struct TokenUser {
    sid: *const u8,
    attributes: u32,
}

#[derive(Debug, PartialEq, Eq)]
struct Owner {
    sid: Vec<u8>,
    session: u32,
}

impl Owner {
    fn from_process(process: RawHandle, pid: u32) -> io::Result<Self> {
        let mut token = std::ptr::null_mut();
        win32(unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) })?;
        if token.is_null() {
            return Err(refused("Windows did not return a process token."));
        }
        let token = unsafe { OwnedHandle::from_raw_handle(token) };

        // Pointer-aligned storage for TOKEN_USER followed by a SID of at most 68 bytes.
        let mut buffer = [0usize; 32];
        let base = buffer.as_mut_ptr().cast::<u8>();
        let capacity = size_of_val(&buffer) as u32;
        let mut length = 0;
        win32(unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                TOKEN_USER,
                base.cast(),
                capacity,
                &mut length,
            )
        })?;
        let length = length as usize;
        if length < size_of::<TokenUser>() || length > capacity as usize {
            return Err(refused("A Windows process SID could not be read."));
        }
        let user = unsafe { base.cast::<TokenUser>().read() };
        let offset = (user.sid as usize).checked_sub(base as usize);
        let bytes = unsafe { std::slice::from_raw_parts(base, length) };
        let sid = offset
            .filter(|&start| start >= size_of::<TokenUser>())
            .and_then(|start| bytes.get(start..))
            .and_then(sid_bytes)
            .ok_or_else(|| refused("A Windows process SID was invalid."))?
            .to_vec();

        let mut session = 0u32;
        let mut session_size = 0;
        win32(unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                TOKEN_SESSION_ID,
                (&mut session as *mut u32).cast(),
                size_of::<u32>() as u32,
                &mut session_size,
            )
        })?;
        let mut process_session = 0;
        win32(unsafe { ProcessIdToSessionId(pid, &mut process_session) })?;
        if session_size as usize != size_of::<u32>() || process_session != session {
            return Err(refused(
                "The Windows process session could not be verified.",
            ));
        }
        Ok(Self { sid, session })
    }
}

/// Compare the user SID and Windows session of two retained process objects.
/// Callers separately validate creation identity and current process state.
pub(super) fn require_same_owner_session(first: RawHandle, second: RawHandle) -> io::Result<()> {
    let owner = Owner::from_process(first, unsafe { GetProcessId(first) })?;
    if owner != Owner::from_process(second, unsafe { GetProcessId(second) })? {
        return Err(refused(
            "The recovery processes belong to different Windows users or sessions.",
        ));
    }
    Ok(())
}

fn sid_bytes(bytes: &[u8]) -> Option<&[u8]> {
    // A SID has a revision byte, a subauthority count, six authority bytes
    // and one 32-bit word for each of at most 15 subauthorities.
    let [1, count @ 0..=15, ..] = bytes else {
        return None;
    };
    bytes.get(..8 + usize::from(*count) * 4)
}

fn process_exited(process: &OwnedHandle) -> io::Result<bool> {
    match unsafe { WaitForSingleObject(process.as_raw_handle(), 0) } {
        WAIT_OBJECT_0 => Ok(true),
        WAIT_TIMEOUT => Ok(false),
        _ => Err(io::Error::last_os_error()),
    }
}

fn process_image(process: &OwnedHandle) -> io::Result<PathBuf> {
    let mut image = vec![0u16; 32_768];
    let mut len = image.len() as u32;
    win32(unsafe {
        QueryFullProcessImageNameW(process.as_raw_handle(), 0, image.as_mut_ptr(), &mut len)
    })?;
    let image = image
        .get(..len as usize)
        .filter(|image| !image.contains(&0))
        .ok_or_else(|| refused("The Windows process image path was invalid."))?;
    let path = PathBuf::from(OsString::from_wide(image));
    if !path.is_absolute() {
        return Err(refused("The Windows process image path was incomplete."));
    }
    Ok(path)
}

fn image_digest(path: &Path) -> io::Result<String> {
    let directory = paths::Directory::open(path.parent().ok_or_else(|| {
        refused("The legacy uninstaller worker image directory was unavailable.")
    })?)?;
    let leaf = path
        .file_name()
        .and_then(OsStr::to_str)
        .ok_or_else(|| refused("The legacy uninstaller worker image name was unavailable."))?;
    windows::sha256(&mut directory.open_file(leaf)?)
}

fn verify_candidate(candidate: &Candidate, started: u64, current: &Owner) -> io::Result<()> {
    let process = unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE,
            0,
            candidate.pid,
        )
    };
    if process.is_null() {
        // Access denied and process-exit races both require a fresh attempt.
        return Err(io::Error::last_os_error());
    }
    let process = unsafe { OwnedHandle::from_raw_handle(process) };
    let mut creation = FileTime::default();
    let mut exit = FileTime::default();
    let mut kernel = FileTime::default();
    let mut user = FileTime::default();
    win32(unsafe {
        GetProcessTimes(
            process.as_raw_handle(),
            &mut creation,
            &mut exit,
            &mut kernel,
            &mut user,
        )
    })?;
    if unsafe { GetProcessId(process.as_raw_handle()) } != candidate.pid
        || creation.ticks() == 0
        || creation.ticks() > started
    {
        return Err(refused(
            "A Windows process changed during the legacy idle check.",
        ));
    }
    if process_exited(&process)? {
        return Ok(());
    }

    let owner = Owner::from_process(process.as_raw_handle(), candidate.pid)?;
    let image = process_image(&process)?;
    if !image
        .file_name()
        .is_some_and(|leaf| leaf.eq_ignore_ascii_case(&candidate.leaf))
    {
        return Err(refused(
            "A Windows process image changed during the legacy idle check.",
        ));
    }
    if process_exited(&process)?
        || (candidate.kind == CandidateKind::Java && owner.sid != current.sid)
    {
        return Ok(());
    }

    // Session IDs are verified but never used to discard same-user processes.
    // The historical app can use system Java. A same-user stock Java image can
    // therefore be managed even if the app has exited and no PID file remains.
    let message = match candidate.kind {
        CandidateKind::Java => "A Java process for this user is still running. Legacy library inactivity could not be verified.",
        CandidateKind::ReceiptBroker => "A possible registered Yomikura uninstall controller is still running.",
        CandidateKind::ReceiptWorker => "A possible receipted Yomikura uninstall worker is still running.",
        CandidateKind::Uninstaller => {
            // The on-disk path can have changed since the image was mapped. A
            // match gives a specific diagnostic; a mismatch cannot grant admission.
            if image_digest(&image).is_ok_and(|digest| legacy_bridge::is_public_uninstaller_digest(&digest)) {
                "A verified legacy Yomikura uninstaller worker is still running."
            } else {
                "A possible legacy uninstaller worker is still running."
            }
        }
    };
    Err(io::Error::new(io::ErrorKind::WouldBlock, message))
}

/// Call while holding both verified flat-image exclusions, including at the
/// last safe point before replacing legacy controls. Retain those exclusions
/// through the cutover. Toolhelp's process snapshot spans Windows sessions;
/// an inaccessible candidate in any session refuses admission. This check
/// covers stock uninstaller workers across SIDs and stock Java under the
/// installing SID. A receipted P0 bridge must additionally fence the old
/// registered broker: it can release its catalog lease before spawning a
/// worker. Historical Setup or
/// copied/renamed legacy executables started outside the supported ingress do
/// not participate in that fence. Absence here grants no clean-close evidence.
pub(super) fn require_idle_legacy_processes() -> io::Result<()> {
    require_idle(Census::capture()?)
}

/// The caller separately fences the exact registered broker and direct
/// installed uninstaller. Search every session for the known broker leaf and
/// possible detached P0 workers, refusing uncertain ownership.
pub(super) fn require_idle_p0_removal(broker_leaf: &str) -> io::Result<()> {
    let census = Census::capture_matching(|leaf| {
        if leaf.eq_ignore_ascii_case(broker_leaf) {
            Some(CandidateKind::ReceiptBroker)
        } else {
            candidate_kind(leaf).filter(|kind| *kind == CandidateKind::ReceiptWorker)
        }
    })?;
    require_idle(census)
}

fn require_idle(census: Census) -> io::Result<()> {
    let current = Owner::from_process(unsafe { GetCurrentProcess() }, std::process::id())?;
    for candidate in &census.candidates {
        verify_candidate(candidate, census.started, &current)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::process::{Child, Command, Stdio};
    use std::time::{SystemTime, UNIX_EPOCH};

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> io::Result<Self> {
            let base = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir);
            let tick = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = base.join(format!("legacy-processes-{}-{tick}", std::process::id()));
            fs::create_dir(&path)?;
            Ok(Self(path))
        }

        fn spawn(&self, name: &str) -> io::Result<FixtureChild> {
            let path = self.0.join(name);
            fs::copy(std::env::current_exe()?, &path)?;
            let child = Command::new(path)
                .args([
                    "--exact",
                    "legacy_processes::tests::read_until_parent_closes",
                    "--ignored",
                ])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()?;
            Ok(FixtureChild(child))
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for name in ["java.exe", "Un.exe"] {
                let _ = fs::remove_file(self.0.join(name));
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    struct FixtureChild(Child);

    impl Drop for FixtureChild {
        fn drop(&mut self) {
            drop(self.0.stdin.take());
            let _ = self.0.wait();
        }
    }

    #[test]
    #[ignore = "subprocess entry point"]
    fn read_until_parent_closes() -> io::Result<()> {
        io::copy(&mut io::stdin().lock(), &mut io::sink())?;
        Ok(())
    }

    #[test]
    fn candidate_names_cover_stock_images_case_insensitively() {
        for name in ["java.exe", "JaVaW.EXE"] {
            assert_eq!(candidate_kind(OsStr::new(name)), Some(CandidateKind::Java));
        }
        for name in ["Un.exe", "UN_123.EXE", "Un_A.exe"] {
            assert_eq!(
                candidate_kind(OsStr::new(name)),
                Some(CandidateKind::Uninstaller)
            );
        }
        assert_eq!(
            candidate_kind(OsStr::new("Uninstall-Worker-18-946715.EXE")),
            Some(CandidateKind::ReceiptWorker)
        );
        assert_eq!(
            candidate_kind(OsStr::new("uninstall-worker-18-bogus.exe")),
            None
        );
        for name in ["uninstall.exe", "javac.exe", "java.exe.old", "un_other.bak"] {
            assert_eq!(candidate_kind(OsStr::new(name)), None);
        }
    }

    #[test]
    fn refuses_invalid_or_truncated_token_sids() {
        assert!(sid_bytes(&[1, 16, 0, 0, 0, 0, 0, 5]).is_none());
        assert!(sid_bytes(&[1, 1, 0, 0, 0, 0, 0, 5, 18, 0, 0]).is_none());
        assert!(sid_bytes(&[2, 0, 0, 0, 0, 0, 0, 5]).is_none());
        assert_eq!(
            sid_bytes(&[1, 1, 0, 0, 0, 0, 0, 5, 18, 0, 0, 0, 99])
                .unwrap()
                .len(),
            12
        );
    }

    #[test]
    fn census_refuses_simultaneous_named_children_without_stopping_them() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let mut java = fixture.spawn("java.exe")?;
        let mut worker = fixture.spawn("Un.exe")?;
        let current = Owner::from_process(unsafe { GetCurrentProcess() }, std::process::id())?;
        let census = Census::capture()?;
        for (child, kind) in [
            (&mut java.0, CandidateKind::Java),
            (&mut worker.0, CandidateKind::Uninstaller),
        ] {
            let candidate = census
                .candidates
                .iter()
                .find(|row| row.pid == child.id())
                .unwrap();
            assert_eq!(candidate.kind, kind);
            let error = verify_candidate(candidate, census.started, &current).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::WouldBlock);
            assert!(child.try_wait()?.is_none());
        }
        assert!(require_idle_legacy_processes().is_err());
        Ok(())
    }

    #[test]
    fn a_retained_snapshot_process_has_positive_exit_evidence() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let mut java = fixture.spawn("java.exe")?;
        let current = Owner::from_process(unsafe { GetCurrentProcess() }, std::process::id())?;
        let census = Census::capture()?;
        let pid = java.0.id();
        let candidate = census.candidates.iter().find(|row| row.pid == pid).unwrap();
        let handle = unsafe { OpenProcess(SYNCHRONIZE, 0, pid) };
        assert!(!handle.is_null());
        let handle = unsafe { OwnedHandle::from_raw_handle(handle) };
        drop(java.0.stdin.take());
        assert!(java.0.wait()?.success());
        drop(java);

        // Hold the same object through exit verification. Opening an old
        // PID a second time would race teardown and reuse.
        assert!(process_exited(&handle)?);
        verify_candidate(candidate, census.started, &current)?;
        Ok(())
    }
}
