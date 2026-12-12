//! Parent transport for the opt-in Windows readiness child. The coordinator
//! owns admission, pinned image and directory ancestry, ACL and WebView2
//! policy preflight, process creation, and durable interruption recovery.

#[path = "probe_acl.rs"]
mod probe_acl;

use std::ffi::c_void;
use std::fs::File;
use std::io::{self, Read, Write};
use std::mem::{size_of, size_of_val};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

const MODE: &str = "--lifecycle-startup-probe-v1";
const REQUEST: &[u8; 8] = b"YKP1REQ1";
const ACK: &[u8; 8] = b"YKP1ACK1";
const LIMIT: Duration = Duration::from_secs(15);
const TICK: Duration = Duration::from_millis(10);

const USE_SYSTEM_PREFERRED_RNG: u32 = 2;
const HANDLE_FLAG_INHERIT: u32 = 1;
const DUPLICATE_SAME_ACCESS: u32 = 2;
const FILE_READ_ATTRIBUTES: u32 = 0x80;
const FILE_ATTRIBUTE_TAG_INFO: i32 = 9;
const FILE_ID_INFO: i32 = 18;
const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
const SYNCHRONIZE: u32 = 0x0010_0000;
const TOKEN_QUERY: u32 = 8;
const TOKEN_CAPABILITIES: u32 = 30;
const TOKEN_APP_CONTAINER_SID: u32 = 31;
const TOKEN_IS_LESS_PRIVILEGED_APP_CONTAINER: u32 = 46;
const WAIT_OBJECT_0: u32 = 0;
const WAIT_TIMEOUT: u32 = 258;
const ERROR_BROKEN_PIPE: i32 = 109;
const ERROR_INSUFFICIENT_BUFFER: i32 = 122;
const JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION: i32 = 1;
const PROC_THREAD_ATTRIBUTE_HANDLE_LIST: usize = 0x0002_0002;
const PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES: usize = 0x0002_0009;
const PROC_THREAD_ATTRIBUTE_JOB_LIST: usize = 0x0002_000d;
const PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY: usize = 0x0002_000f;
const ALL_APPLICATION_PACKAGES_OPT_OUT: u32 = 1;

#[derive(Default)]
#[repr(C)]
struct FileId {
    volume: u64,
    id: [u8; 16],
}

#[derive(Clone, Copy, Default)]
#[repr(C)]
struct FileTime {
    low: u32,
    high: u32,
}

#[derive(Default)]
#[repr(C)]
struct JobAccounting {
    time: [i64; 4],
    page_faults: u32,
    total_processes: u32,
    active_processes: u32,
    terminated_processes: u32,
}

#[repr(C)]
struct SecurityCapabilities {
    app_container_sid: *mut c_void,
    capabilities: *mut c_void,
    count: u32,
    reserved: u32,
}

#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> RawHandle;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> RawHandle;
    fn GetProcessId(process: RawHandle) -> u32;
    fn GetProcessIdOfThread(thread: RawHandle) -> u32;
    fn GetProcessTimes(
        process: RawHandle,
        creation: *mut FileTime,
        exit: *mut FileTime,
        kernel: *mut FileTime,
        user: *mut FileTime,
    ) -> i32;
    fn GetExitCodeProcess(process: RawHandle, code: *mut u32) -> i32;
    fn ResumeThread(thread: RawHandle) -> u32;
    fn WaitForSingleObject(handle: RawHandle, milliseconds: u32) -> u32;
    fn GetFileInformationByHandleEx(
        handle: RawHandle,
        class: i32,
        out: *mut c_void,
        size: u32,
    ) -> i32;
    fn DuplicateHandle(
        source_process: RawHandle,
        source: RawHandle,
        target_process: RawHandle,
        target: *mut RawHandle,
        access: u32,
        inherit: i32,
        options: u32,
    ) -> i32;
    fn GetHandleInformation(handle: RawHandle, flags: *mut u32) -> i32;
    fn CreatePipe(
        read: *mut RawHandle,
        write: *mut RawHandle,
        security: *const c_void,
        size: u32,
    ) -> i32;
    fn PeekNamedPipe(
        pipe: RawHandle,
        buffer: *mut c_void,
        length: u32,
        read: *mut u32,
        available: *mut u32,
        message: *mut u32,
    ) -> i32;
    fn CreateJobObjectW(security: *const c_void, name: *const u16) -> RawHandle;
    fn IsProcessInJob(process: RawHandle, job: RawHandle, result: *mut i32) -> i32;
    fn QueryInformationJobObject(
        job: RawHandle,
        class: i32,
        info: *mut c_void,
        size: u32,
        returned: *mut u32,
    ) -> i32;
    fn InitializeProcThreadAttributeList(
        list: *mut c_void,
        count: u32,
        flags: u32,
        size: *mut usize,
    ) -> i32;
    fn UpdateProcThreadAttribute(
        list: *mut c_void,
        flags: u32,
        attribute: usize,
        value: *const c_void,
        size: usize,
        previous: *mut c_void,
        returned: *mut usize,
    ) -> i32;
    fn DeleteProcThreadAttributeList(list: *mut c_void);
}

#[link(name = "bcrypt")]
extern "system" {
    fn BCryptGenRandom(algorithm: RawHandle, output: *mut u8, length: u32, flags: u32) -> i32;
}

#[link(name = "advapi32")]
extern "system" {
    fn OpenProcessToken(process: RawHandle, access: u32, token: *mut RawHandle) -> i32;
    fn GetTokenInformation(
        token: RawHandle,
        class: u32,
        info: *mut c_void,
        size: u32,
        returned: *mut u32,
    ) -> i32;
    fn EqualSid(first: *const c_void, second: *const c_void) -> i32;
    fn FreeSid(sid: *mut c_void) -> *mut c_void;
}

#[link(name = "userenv")]
extern "system" {
    fn DeriveAppContainerSidFromAppContainerName(name: *const u16, sid: *mut *mut c_void) -> i32;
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

fn new_handle(handle: RawHandle) -> io::Result<OwnedHandle> {
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    // The Win32 constructors using this helper return a newly owned handle.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}

struct AppContainerSid(*mut c_void);

impl AppContainerSid {
    fn for_run(nonce: &[u8; 16]) -> io::Result<Self> {
        let hex: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
        let name: Vec<_> = format!("Yomikura.StartupProbe.{hex}")
            .encode_utf16()
            .chain([0])
            .collect();
        let mut sid = null_mut();
        let result = unsafe { DeriveAppContainerSidFromAppContainerName(name.as_ptr(), &mut sid) };
        if result < 0 || sid.is_null() {
            return Err(io::Error::other(format!(
                "Derive probe AppContainer SID: 0x{result:08x}"
            )));
        }
        Ok(Self(sid))
    }

    fn require_token(&self, process: &OwnedHandle) -> io::Result<()> {
        let mut token = null_mut();
        win32(unsafe {
            OpenProcessToken(
                process.as_raw_handle(),
                TOKEN_QUERY | probe_acl::TOKEN_DUPLICATE,
                &mut token,
            )
        })?;
        let token = new_handle(token)?;
        let mut lpac = 0u32;
        let mut capabilities = [0usize; 16];
        let mut container = 0u32;
        token_info(&token, 29, &mut container)?;
        let query =
            token_info(&token, TOKEN_IS_LESS_PRIVILEGED_APP_CONTAINER, &mut lpac).map(|()| lpac);
        probe_acl::require_restricted(token.as_raw_handle(), query)?;
        token_info(&token, TOKEN_CAPABILITIES, &mut capabilities)?;
        probe_acl::require_capabilities(&capabilities)?;
        if container != 1 {
            return Err(refused("The probe process lacks the required LPAC token."));
        }
        // The first pointer refers to SID storage within this kernel-filled buffer.
        let mut sid_info = [0usize; 16];
        token_info(&token, TOKEN_APP_CONTAINER_SID, &mut sid_info)?;
        if sid_info[0] == 0 || unsafe { EqualSid(sid_info[0] as *const c_void, self.0) } == 0 {
            return Err(refused(
                "The probe process belongs to a different AppContainer.",
            ));
        }
        Ok(())
    }
}

impl Drop for AppContainerSid {
    fn drop(&mut self) {
        unsafe { FreeSid(self.0) };
    }
}

fn token_info<T>(token: &OwnedHandle, class: u32, info: &mut T) -> io::Result<()> {
    let mut size = 0;
    win32(unsafe {
        GetTokenInformation(
            token.as_raw_handle(),
            class,
            (info as *mut T).cast(),
            size_of::<T>() as u32,
            &mut size,
        )
    })
}

fn file_info<T: Default>(file: &File, class: i32) -> io::Result<T> {
    let mut info = T::default();
    win32(unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            class,
            (&mut info as *mut T).cast(),
            size_of::<T>() as u32,
        )
    })?;
    Ok(info)
}

fn pipe() -> io::Result<(File, File)> {
    let [mut read, mut write] = [null_mut(); 2];
    // These original endpoints are noninheritable. Only the child ends
    // receive temporary inheritable duplicates during creation.
    win32(unsafe { CreatePipe(&mut read, &mut write, null(), 4096) })?;
    Ok((
        File::from(new_handle(read)?),
        File::from(new_handle(write)?),
    ))
}

fn inherit(handle: RawHandle, access: Option<u32>) -> io::Result<OwnedHandle> {
    let current = unsafe { GetCurrentProcess() };
    let mut duplicate = null_mut();
    win32(unsafe {
        DuplicateHandle(
            current,
            handle,
            current,
            &mut duplicate,
            access.unwrap_or_default(),
            1,
            if access.is_none() {
                DUPLICATE_SAME_ACCESS
            } else {
                0
            },
        )
    })?;
    new_handle(duplicate)
}

struct Attributes(Vec<usize>);

impl Attributes {
    fn new(count: u32) -> io::Result<Self> {
        let mut size = 0;
        let result = unsafe { InitializeProcThreadAttributeList(null_mut(), count, 0, &mut size) };
        if result != 0
            || io::Error::last_os_error().raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER)
            || size == 0
        {
            return Err(refused("Could not size the probe creation attributes."));
        }
        let mut buffer = vec![0usize; size.div_ceil(size_of::<usize>())];
        win32(unsafe {
            InitializeProcThreadAttributeList(buffer.as_mut_ptr().cast(), count, 0, &mut size)
        })?;
        Ok(Self(buffer))
    }

    fn as_ptr(&mut self) -> *mut c_void {
        self.0.as_mut_ptr().cast()
    }

    // The pointed-to values must stay at their original addresses until drop.
    unsafe fn set<T>(&mut self, name: usize, value: &T) -> io::Result<()> {
        win32(UpdateProcThreadAttribute(
            self.as_ptr(),
            0,
            name,
            (value as *const T).cast(),
            size_of_val(value),
            null_mut(),
            null_mut(),
        ))
    }
}

impl Drop for Attributes {
    fn drop(&mut self) {
        unsafe { DeleteProcThreadAttributeList(self.as_ptr()) };
    }
}

pub(super) struct ProbeParent {
    nonce: [u8; 16],
    sid: AppContainerSid,
    job: OwnedHandle,
}

impl ProbeParent {
    pub(super) fn new() -> io::Result<Self> {
        let mut nonce = [0; 16];
        let result = unsafe {
            BCryptGenRandom(null_mut(), nonce.as_mut_ptr(), 16, USE_SYSTEM_PREFERRED_RNG)
        };
        if result < 0 || nonce == [0; 16] {
            return Err(io::Error::other("Could not generate a probe nonce."));
        }
        Ok(Self {
            nonce,
            sid: AppContainerSid::for_run(&nonce)?,
            // Fresh unnamed job with default limits (including no breakaway
            // and no kill-on-close). Never hand this handle to the child.
            job: new_handle(unsafe { CreateJobObjectW(null(), null()) })?,
        })
    }

    pub(super) fn nonce(&self) -> [u8; 16] {
        self.nonce
    }

    /// SID used by the coordinator to grant only its authorized scratch and
    /// image access. Valid for as long as this parent is held.
    pub(super) fn app_container_sid(&self) -> *const c_void {
        self.sid.0
    }

    /// Supply the exact Windows attributes and argument tail to one synchronous
    /// creation of the admitted, suspended probe. The callback receives the
    /// STARTUPINFOEX attribute pointer first and the argument tail second.
    ///
    /// # Safety
    /// The caller must complete ACL, environment and policy preflight, pin
    /// the executable through creation and scratch ancestors through drain,
    /// and keep the admission gate held. It must serialize all inheriting
    /// creates in this parent. The callback must use the attributes with STARTUPINFOEX, bInheritHandles
    /// TRUE, CREATE_SUSPENDED and EXTENDED_STARTUPINFO_PRESENT, without
    /// STARTF_USESTDHANDLES or alternate parent/job settings. Return the owned
    /// process and initial thread handles from the same successful creation.
    /// Bind creation durably to the outstanding admission before running the
    /// attempt. An uncertain creation requires recovery under that admission.
    pub(super) unsafe fn create_suspended<'a>(
        self,
        scratch: &'a File,
        create: impl FnOnce(*mut c_void, &str) -> io::Result<(OwnedHandle, OwnedHandle)>,
    ) -> io::Result<ProbeAttempt<'a>> {
        let [attributes, _]: [u32; 2] = file_info(scratch, FILE_ATTRIBUTE_TAG_INFO)?;
        if attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)
            != FILE_ATTRIBUTE_DIRECTORY
        {
            return Err(refused(
                "The probe scratch pin is not an ordinary directory.",
            ));
        }
        let directory = file_info(scratch, FILE_ID_INFO)?;
        let (child_request, parent_request) = pipe()?;
        let (parent_response, child_response) = pipe()?;
        let (child, thread) = {
            let inherited = [
                inherit(child_request.as_raw_handle(), None)?,
                inherit(child_response.as_raw_handle(), None)?,
                inherit(scratch.as_raw_handle(), Some(FILE_READ_ATTRIBUTES))?,
            ];
            let handles = inherited.each_ref().map(AsRawHandle::as_raw_handle);
            let arguments = arguments(handles)?;
            let jobs = [self.job.as_raw_handle()];
            #[cfg(yomi_probe_com)]
            let mut com = probe_acl::Capability::com_only()?;
            let security = SecurityCapabilities {
                app_container_sid: self.sid.0,
                #[cfg(yomi_probe_com)]
                capabilities: (&mut com as *mut probe_acl::Capability).cast(),
                #[cfg(not(yomi_probe_com))]
                capabilities: null_mut(),
                count: u32::from(cfg!(yomi_probe_com)),
                reserved: 0,
            };
            let opt_out = ALL_APPLICATION_PACKAGES_OPT_OUT;
            // Drop the initialized list first, then its attribute values and
            // the three temporary inheritable handles, including on error.
            let mut list = Attributes::new(4)?;
            list.set(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, &handles)?;
            list.set(PROC_THREAD_ATTRIBUTE_JOB_LIST, &jobs)?;
            list.set(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &security)?;
            list.set(
                PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY,
                &opt_out,
            )?;
            create(list.as_ptr(), &arguments)?
        };
        Ok(ProbeAttempt {
            parent: self,
            child,
            thread,
            directory,
            _scratch: scratch,
            transport: Some((parent_request, parent_response)),
        })
    }
}

fn arguments(handles: [RawHandle; 3]) -> io::Result<String> {
    let values = handles.map(|handle| handle as usize);
    if values
        .iter()
        .any(|&value| !(4..i32::MAX as usize).contains(&value) || value % 4 != 0)
        || values[0] == values[1]
        || values[..2].contains(&values[2])
    {
        return Err(refused("The probe received an invalid handle list."));
    }
    for handle in handles {
        let mut flags = 0;
        win32(unsafe { GetHandleInformation(handle, &mut flags) })?;
        if flags & HANDLE_FLAG_INHERIT == 0 {
            return Err(refused("The probe received a noninheritable child handle."));
        }
    }
    let [request, response, directory] = values;
    Ok(format!("{MODE} {request} {response} {directory}"))
}

pub(super) struct ProbeAttempt<'a> {
    parent: ProbeParent,
    child: OwnedHandle,
    thread: OwnedHandle,
    directory: FileId,
    _scratch: &'a File,
    transport: Option<(File, File)>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Identity {
    pid: u32,
    created: u64,
}

/// Evidence from one authenticated acknowledgement followed by clean exit
/// of the exact child and an empty private job. Operation binding is the
/// coordinator's responsibility before it can record a durable trial result.
pub(super) struct ProbeCompleted {
    nonce: [u8; 16],
    child: Identity,
    browser: Identity,
}

impl ProbeCompleted {
    pub(super) fn child(&self) -> (u32, u64) {
        (self.child.pid, self.child.created)
    }

    pub(super) fn browser(&self) -> (u32, u64) {
        (self.browser.pid, self.browser.created)
    }

    pub(super) fn nonce(&self) -> [u8; 16] {
        self.nonce
    }
}

impl ProbeAttempt<'_> {
    pub(super) fn child(&self) -> io::Result<(u32, u64)> {
        let identity = process_identity(&self.child)?;
        Ok((identity.pid, identity.created))
    }

    /// Exit evidence for the held attempt after a failed observation. The
    /// coordinator still owns any durable recovery and scratch cleanup.
    pub(super) fn is_drained(&self) -> io::Result<bool> {
        Ok(exited(&self.child)? && self.parent.active_job_processes()? == 0)
    }

    /// Call only after binding `child()` to the outstanding admission while
    /// the initial thread is suspended. Retain the attempt and admission on
    /// failure until independent exit/recovery evidence is available.
    pub(super) fn observe(&mut self) -> io::Result<ProbeCompleted> {
        let (mut request, mut response) = self
            .transport
            .take()
            .ok_or_else(|| refused("The suspended probe creation has already been used."))?;
        let deadline = Instant::now() + LIMIT;
        let nonce = self.parent.nonce;
        let child = process_identity(&self.child)?;
        self.parent.verify_live(&self.child, child)?;
        if unsafe { GetProcessIdOfThread(self.thread.as_raw_handle()) } != child.pid {
            return Err(refused(
                "The probe thread does not belong to the admitted child.",
            ));
        }

        // Both writes fit in the private pipe's 4096-byte buffer. The second
        // follows the acknowledgement, which proves consumption of the first.
        request.write_all(&request_frame(child, &nonce, &self.directory))?;
        if unsafe { ResumeThread(self.thread.as_raw_handle()) } != 1 {
            return Err(refused(
                "The probe child did not have exactly one suspension.",
            ));
        }
        let frame = read_ack(&mut response, &self.child, deadline)?;
        let browser = parse_ack(frame, &nonce, child)?;
        let browser_handle = new_handle(unsafe {
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE,
                0,
                browser.pid,
            )
        })?;
        self.parent.verify_live(&browser_handle, browser)?;
        self.parent.verify_live(&self.child, child)?;
        require_budget(deadline)?;
        request.write_all(&[1])?;
        drop(request);

        self.wait_for_drain(&browser_handle, deadline)?;
        let mut code = 0;
        win32(unsafe { GetExitCodeProcess(self.child.as_raw_handle(), &mut code) })?;
        if code != 0 || !response_drained(&response)? {
            return Err(refused("The readiness trial did not complete cleanly."));
        }
        require_budget(deadline)?;
        Ok(ProbeCompleted {
            nonce,
            child,
            browser,
        })
    }

    fn wait_for_drain(&self, browser: &OwnedHandle, deadline: Instant) -> io::Result<()> {
        loop {
            require_budget(deadline)?;
            if self.is_drained()? && exited(browser)? {
                return Ok(());
            }
            wait_tick(deadline)?;
        }
    }
}

impl ProbeParent {
    fn verify_live(&self, process: &OwnedHandle, identity: Identity) -> io::Result<()> {
        if process_identity(process)? != identity {
            return Err(refused("The probe process creation identity changed."));
        }
        let mut member = 0;
        win32(unsafe {
            IsProcessInJob(
                process.as_raw_handle(),
                self.job.as_raw_handle(),
                &mut member,
            )
        })?;
        if member == 0 {
            return Err(refused("The probe process is outside its private job."));
        }
        self.sid.require_token(process)?;
        if exited(process)? {
            return Err(refused("The probe process exited before authentication."));
        }
        Ok(())
    }

    fn active_job_processes(&self) -> io::Result<u32> {
        Ok(self.job_accounting()?.active_processes)
    }

    fn job_accounting(&self) -> io::Result<JobAccounting> {
        let mut info = JobAccounting::default();
        win32(unsafe {
            QueryInformationJobObject(
                self.job.as_raw_handle(),
                JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION,
                (&mut info as *mut JobAccounting).cast(),
                size_of::<JobAccounting>() as u32,
                null_mut(),
            )
        })?;
        Ok(info)
    }
}

fn process_identity(process: &OwnedHandle) -> io::Result<Identity> {
    let pid = unsafe { GetProcessId(process.as_raw_handle()) };
    if pid == 0 {
        return Err(io::Error::last_os_error());
    }
    let [mut created, mut exit, mut kernel, mut user] = [FileTime::default(); 4];
    win32(unsafe {
        GetProcessTimes(
            process.as_raw_handle(),
            &mut created,
            &mut exit,
            &mut kernel,
            &mut user,
        )
    })?;
    let created = (u64::from(created.high) << 32) | u64::from(created.low);
    if created == 0 {
        return Err(refused("The probe process creation time is unavailable."));
    }
    Ok(Identity { pid, created })
}

fn exited(process: &OwnedHandle) -> io::Result<bool> {
    match unsafe { WaitForSingleObject(process.as_raw_handle(), 0) } {
        WAIT_OBJECT_0 => Ok(true),
        WAIT_TIMEOUT => Ok(false),
        _ => Err(io::Error::last_os_error()),
    }
}

fn request_frame(child: Identity, nonce: &[u8; 16], directory: &FileId) -> [u8; 60] {
    let mut frame = [0; 60];
    frame[..8].copy_from_slice(REQUEST);
    frame[8..12].copy_from_slice(&child.pid.to_le_bytes());
    frame[12..20].copy_from_slice(&child.created.to_le_bytes());
    frame[20..36].copy_from_slice(nonce);
    frame[36..44].copy_from_slice(&directory.volume.to_le_bytes());
    frame[44..].copy_from_slice(&directory.id);
    frame
}

fn parse_ack(frame: [u8; 36], nonce: &[u8; 16], child: Identity) -> io::Result<Identity> {
    let pid = u32::from_le_bytes(frame[24..28].try_into().unwrap());
    let created = u64::from_le_bytes(frame[28..].try_into().unwrap());
    if &frame[..8] != ACK
        || &frame[8..24] != nonce
        || pid == 0
        || pid == child.pid
        || created < child.created
    {
        return Err(refused("The readiness acknowledgement was invalid."));
    }
    Ok(Identity { pid, created })
}

fn pipe_bytes(pipe: &File) -> io::Result<u32> {
    let mut available = 0;
    win32(unsafe {
        PeekNamedPipe(
            pipe.as_raw_handle(),
            null_mut(),
            0,
            null_mut(),
            &mut available,
            null_mut(),
        )
    })?;
    Ok(available)
}

fn read_ack(pipe: &mut File, child: &OwnedHandle, deadline: Instant) -> io::Result<[u8; 36]> {
    let mut frame = [0; 36];
    loop {
        require_budget(deadline)?;
        if exited(child)? {
            return Err(refused("The probe child exited before acknowledgement."));
        }
        match pipe_bytes(pipe)? as usize {
            size if size == frame.len() => {
                // The parent owns the only read end; nobody can consume the
                // available bytes between this peek and read.
                pipe.read_exact(&mut frame)?;
                return Ok(frame);
            }
            size if size > frame.len() => {
                return Err(refused("Oversized readiness acknowledgement."))
            }
            _ => wait_tick(deadline)?,
        }
    }
}

fn response_drained(pipe: &File) -> io::Result<bool> {
    match pipe_bytes(pipe) {
        Ok(0) => Err(refused("The probe response pipe still has a writer.")),
        Ok(_) => Ok(false),
        Err(error) if error.raw_os_error() == Some(ERROR_BROKEN_PIPE) => Ok(true),
        Err(error) => Err(error),
    }
}

fn require_budget(deadline: Instant) -> io::Result<()> {
    if Instant::now() >= deadline {
        return Err(io::ErrorKind::TimedOut.into());
    }
    Ok(())
}

fn wait_tick(deadline: Instant) -> io::Result<()> {
    require_budget(deadline)?;
    std::thread::sleep(TICK.min(deadline.saturating_duration_since(Instant::now())));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;

    fn current() -> io::Result<OwnedHandle> {
        new_handle(unsafe {
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE,
                0,
                std::process::id(),
            )
        })
    }

    #[test]
    fn a_query_error_or_claim_cannot_admit_an_ordinary_token() -> io::Result<()> {
        let mut raw = null_mut();
        win32(unsafe {
            OpenProcessToken(
                GetCurrentProcess(),
                TOKEN_QUERY | probe_acl::TOKEN_DUPLICATE,
                &mut raw,
            )
        })?;
        let token = new_handle(raw)?;
        let check = |query| probe_acl::require_restricted(token.as_raw_handle(), query);
        assert!(check(Ok(0)).is_err());
        assert!(check(Ok(1)).is_err());
        assert!(check(Err(io::Error::from_raw_os_error(87))).is_err());
        let unexpected = check(Err(io::Error::from_raw_os_error(5))).unwrap_err();
        assert_eq!(unexpected.raw_os_error(), Some(5));
        Ok(())
    }

    #[test]
    fn request_and_ack_match_the_child_wire_format() -> io::Result<()> {
        let child = Identity {
            pid: 12,
            created: 40,
        };
        let browser = Identity {
            pid: 14,
            created: 50,
        };
        let nonce = [0xab; 16];
        let directory = FileId {
            volume: 0x0102,
            id: [0xcd; 16],
        };
        assert_eq!(
            request_frame(child, &nonce, &directory).as_slice(),
            [
                REQUEST.as_slice(),
                &[12, 0, 0, 0],
                &[40, 0, 0, 0, 0, 0, 0, 0],
                &nonce,
                &[2, 1, 0, 0, 0, 0, 0, 0],
                &directory.id,
            ]
            .concat(),
        );
        let mut ack = [0; 36];
        ack[..8].copy_from_slice(ACK);
        ack[8..24].copy_from_slice(&nonce);
        ack[24..28].copy_from_slice(&browser.pid.to_le_bytes());
        ack[28..].copy_from_slice(&browser.created.to_le_bytes());
        assert_eq!(parse_ack(ack, &nonce, child)?, browser);
        for (index, replacement) in [(0, b'Z'), (8, 0), (24, 0), (24, 12), (28, 39)] {
            let mut forged = ack;
            forged[index] = replacement;
            assert!(parse_ack(forged, &nonce, child).is_err());
        }
        Ok(())
    }

    #[test]
    fn acknowledgement_pipe_refuses_surplus_bytes_live_writers_and_timeout() -> io::Result<()> {
        let child = current()?;
        let (mut read, mut write) = pipe()?;
        let deadline = Instant::now() + Duration::from_millis(20);
        assert_eq!(
            read_ack(&mut read, &child, deadline).unwrap_err().kind(),
            io::ErrorKind::TimedOut
        );
        assert!(response_drained(&read).is_err());
        write.write_all(&[1; 36])?;
        assert_eq!(
            read_ack(&mut read, &child, Instant::now() + LIMIT)?,
            [1; 36]
        );
        write.write_all(&[2; 37])?;
        assert_eq!(
            read_ack(&mut read, &child, Instant::now() + LIMIT)
                .unwrap_err()
                .kind(),
            io::ErrorKind::PermissionDenied
        );
        assert!(!response_drained(&read)?);
        drop(write);
        // Unread trailing bytes remain visible after the writer dies.
        assert!(!response_drained(&read)?);
        read.read_exact(&mut [0; 37])?;
        assert!(response_drained(&read)?);
        Ok(())
    }

    #[test]
    fn refuses_wrong_creation_identity_and_an_unrelated_live_process() -> io::Result<()> {
        let parent = ProbeParent::new()?;
        let process = current()?;
        assert!(!exited(&process)?);
        let identity = process_identity(&process)?;
        let forged = Identity {
            created: identity.created + 1,
            ..identity
        };
        assert_eq!(
            parent
                .verify_live(&process, forged)
                .unwrap_err()
                .to_string(),
            "The probe process creation identity changed."
        );
        assert_eq!(
            parent
                .verify_live(&process, identity)
                .unwrap_err()
                .to_string(),
            "The probe process is outside its private job."
        );
        assert!(parent.sid.require_token(&process).is_err());
        assert_eq!(parent.active_job_processes()?, 0);
        Ok(())
    }

    #[test]
    fn passes_only_the_three_inheritable_probe_handles_to_creation() -> io::Result<()> {
        let scratch = OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .custom_flags(0x0200_0000) // FILE_FLAG_BACKUP_SEMANTICS
            .open(std::env::current_dir()?)?;
        let parent = ProbeParent::new()?;
        // No process is created in this fixture. The callback observes only
        // the initialized attributes and the live child handle duplicates.
        let result = unsafe {
            parent.create_suspended(&scratch, |list, arguments| {
                assert!(!list.is_null());
                let mut args = arguments.split(' ');
                assert_eq!(args.next(), Some(MODE));
                let mut count = 0;
                for arg in args {
                    let handle = arg.parse::<usize>().unwrap() as RawHandle;
                    let mut flags = 0;
                    win32(GetHandleInformation(handle, &mut flags))?;
                    assert_eq!(flags & HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
                    count += 1;
                }
                assert_eq!(count, 3);
                Err(io::Error::other("fixture stopped before creation"))
            })
        };
        assert!(result.is_err_and(|error| error.to_string() == "fixture stopped before creation"));
        Ok(())
    }
}

#[cfg(test)]
#[path = "probe_lpac_fixture.rs"]
mod lpac_fixture;
