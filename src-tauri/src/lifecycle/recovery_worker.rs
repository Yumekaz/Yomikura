//! Process admission for the installed recovery entry. An initial shell
//! invocation can locate the verified worker and create it. Only the child
//! created from the pinned image can receive a grant for the same bridge.
//! Recovery policy, leases, journaling and mutating effects belong to the
//! coordinator. The protocol assumes the per-user trust boundary of the P1
//! catalog, which does not defend against arbitrary same-user code.

use super::{
    bridge_recovery::{ReadyRecovery, PAYLOAD},
    file_identity,
    legacy_processes::require_same_owner_session,
    Result,
};
use std::ffi::c_void;
use std::fs::File;
use std::io::{self, Read, Write};
use std::mem::{size_of, size_of_val};
use std::os::windows::{
    ffi::OsStrExt,
    io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle},
};
use std::path::Path;
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

pub(super) const MODE: &str = "recover-bridge-worker-v1";
const HELLO: &[u8; 8] = b"YKR1HEL1";
const GRANT: &[u8; 8] = b"YKR1RUN1";
const LIMIT: Duration = Duration::from_secs(15);
const TICK: Duration = Duration::from_millis(10);
const BINDING_SIZE: usize = 320;
const GRANT_SIZE: usize = 48 + BINDING_SIZE;

const HANDLE_FLAG_INHERIT: u32 = 1;
const DUPLICATE_SAME_ACCESS: u32 = 2;
const FILE_TYPE_PIPE: u32 = 3;
const VOLUME_NAME_NT: u32 = 2;
const PROCESS_NAME_NATIVE: u32 = 1;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
const SYNCHRONIZE: u32 = 0x0010_0000;
const WAIT_OBJECT_0: u32 = 0;
const WAIT_TIMEOUT: u32 = 258;
const ERROR_BROKEN_PIPE: i32 = 109;
const ERROR_INSUFFICIENT_BUFFER: i32 = 122;
const PROC_THREAD_ATTRIBUTE_HANDLE_LIST: usize = 0x0002_0002;
const EXTENDED_STARTUPINFO_PRESENT: u32 = 0x0008_0000;
const CREATE_UNICODE_ENVIRONMENT: u32 = 0x0000_0400;
const USE_SYSTEM_PREFERRED_RNG: u32 = 2;

#[repr(C)]
struct StartupInfoEx {
    size: u32,
    reserved: *mut u16,
    desktop: *mut u16,
    title: *mut u16,
    dimensions: [u32; 7],
    flags: u32,
    show_window: u16,
    reserved_bytes: u16,
    reserved_data: *mut u8,
    standard_handles: [RawHandle; 3],
    attributes: *mut c_void,
}

#[derive(Default)]
#[repr(C)]
struct ProcessInformation {
    process: RawHandle,
    thread: RawHandle,
    pid: u32,
    tid: u32,
}

#[derive(Clone, Copy, Default)]
#[repr(C)]
struct FileTime {
    low: u32,
    high: u32,
}

#[link(name = "kernel32")]
extern "system" {
    pub(super) fn CreateProcessW(
        image: *const u16,
        command_line: *mut u16,
        process_security: *const c_void,
        thread_security: *const c_void,
        inherit: i32,
        flags: u32,
        environment: *const c_void,
        current_directory: *const u16,
        startup: *const c_void,
        info: *mut c_void,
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
    fn SetHandleInformation(handle: RawHandle, mask: u32, flags: u32) -> i32;
    fn GetFileType(handle: RawHandle) -> u32;
    fn CreatePipe(
        read: *mut RawHandle,
        write: *mut RawHandle,
        attributes: *const c_void,
        size: u32,
    ) -> i32;
    fn GetNamedPipeServerProcessId(pipe: RawHandle, pid: *mut u32) -> i32;
    fn PeekNamedPipe(
        pipe: RawHandle,
        buffer: *mut c_void,
        length: u32,
        read: *mut u32,
        available: *mut u32,
        message: *mut u32,
    ) -> i32;
    fn GetCurrentProcess() -> RawHandle;
    fn GetProcessId(process: RawHandle) -> u32;
    fn GetProcessTimes(
        process: RawHandle,
        creation: *mut FileTime,
        exit: *mut FileTime,
        kernel: *mut FileTime,
        user: *mut FileTime,
    ) -> i32;
    fn GetExitCodeProcess(process: RawHandle, code: *mut u32) -> i32;
    fn WaitForSingleObject(handle: RawHandle, milliseconds: u32) -> u32;
    fn QueryFullProcessImageNameW(
        process: RawHandle,
        flags: u32,
        image: *mut u16,
        len: *mut u32,
    ) -> i32;
    fn GetFinalPathNameByHandleW(handle: RawHandle, path: *mut u16, size: u32, flags: u32) -> u32;
    fn CompareStringOrdinal(
        first: *const u16,
        first_len: i32,
        second: *const u16,
        second_len: i32,
        ignore_case: i32,
    ) -> i32;
    fn GetSystemDirectoryW(buffer: *mut u16, capacity: u32) -> u32;
    fn GetSystemWindowsDirectoryW(buffer: *mut u16, capacity: u32) -> u32;
}

#[link(name = "bcrypt")]
extern "system" {
    fn BCryptGenRandom(algorithm: RawHandle, output: *mut u8, size: u32, flags: u32) -> i32;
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

fn owned(handle: RawHandle) -> io::Result<OwnedHandle> {
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}

fn pipe() -> io::Result<(File, File)> {
    let [mut read, mut write] = [null_mut(); 2];
    win32(unsafe { CreatePipe(&mut read, &mut write, null(), 4096) })?;
    Ok((File::from(owned(read)?), File::from(owned(write)?)))
}

fn inherit(handle: RawHandle, desired_access: Option<u32>) -> io::Result<OwnedHandle> {
    let process = unsafe { GetCurrentProcess() };
    let mut duplicate = null_mut();
    let flags = if desired_access.is_none() {
        DUPLICATE_SAME_ACCESS
    } else {
        0
    };
    win32(unsafe {
        DuplicateHandle(
            process,
            handle,
            process,
            &mut duplicate,
            desired_access.unwrap_or(0),
            1,
            flags,
        )
    })?;
    owned(duplicate)
}

struct Attributes<'a> {
    storage: Vec<usize>,
    _handles: &'a [RawHandle; 3],
}

impl<'a> Attributes<'a> {
    fn handle_list(handles: &'a [RawHandle; 3]) -> io::Result<Self> {
        let mut bytes = 0;
        let first = unsafe { InitializeProcThreadAttributeList(null_mut(), 1, 0, &mut bytes) };
        if first != 0
            || bytes == 0
            || io::Error::last_os_error().raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER)
        {
            return Err(refused("Could not size the recovery worker attributes."));
        }
        let mut storage = vec![0usize; bytes.div_ceil(size_of::<usize>())];
        win32(unsafe {
            InitializeProcThreadAttributeList(storage.as_mut_ptr().cast(), 1, 0, &mut bytes)
        })?;
        let mut attributes = Self {
            storage,
            _handles: handles,
        };
        win32(unsafe {
            UpdateProcThreadAttribute(
                attributes.as_ptr(),
                0,
                PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                handles.as_ptr().cast(),
                size_of_val(handles),
                null_mut(),
                null_mut(),
            )
        })?;
        Ok(attributes)
    }

    fn as_ptr(&mut self) -> *mut c_void {
        self.storage.as_mut_ptr().cast()
    }
}

impl Drop for Attributes<'_> {
    fn drop(&mut self) {
        unsafe { DeleteProcThreadAttributeList(self.as_ptr()) };
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct ProcessIdentity {
    pid: u32,
    creation: u64,
}

#[cfg(yomi_recovery_qualification)]
pub(super) fn qualification_identity() -> io::Result<(u32, u64)> {
    let identity = ProcessIdentity::of(unsafe { GetCurrentProcess() })?;
    Ok((identity.pid, identity.creation))
}

impl ProcessIdentity {
    fn of(handle: RawHandle) -> io::Result<Self> {
        let pid = unsafe { GetProcessId(handle) };
        if pid == 0 {
            return Err(io::Error::last_os_error());
        }
        let [mut creation, mut exit, mut kernel, mut user] = [FileTime::default(); 4];
        win32(unsafe {
            GetProcessTimes(handle, &mut creation, &mut exit, &mut kernel, &mut user)
        })?;
        let creation = u64::from(creation.high) << 32 | u64::from(creation.low);
        if creation == 0 {
            return Err(refused(
                "The recovery process creation time is unavailable.",
            ));
        }
        Ok(Self { pid, creation })
    }

    fn wire(self) -> [u8; 12] {
        let mut bytes = [0; 12];
        bytes[..4].copy_from_slice(&self.pid.to_le_bytes());
        bytes[4..].copy_from_slice(&self.creation.to_le_bytes());
        bytes
    }
}

fn process_image(handle: RawHandle) -> io::Result<Vec<u16>> {
    let mut image = vec![0u16; 32768];
    let mut size = image.len() as u32;
    win32(unsafe {
        QueryFullProcessImageNameW(handle, PROCESS_NAME_NATIVE, image.as_mut_ptr(), &mut size)
    })?;
    if size == 0 || size as usize >= image.len() {
        return Err(refused("Unresolved recovery process image."));
    }
    image.truncate(size as usize);
    Ok(image)
}

fn file_image(file: &File) -> io::Result<Vec<u16>> {
    let mut image = vec![0u16; 32768];
    let size = unsafe {
        GetFinalPathNameByHandleW(
            file.as_raw_handle(),
            image.as_mut_ptr(),
            image.len() as u32,
            VOLUME_NAME_NT,
        )
    };
    if size == 0 {
        return Err(io::Error::last_os_error());
    }
    if size as usize >= image.len() {
        return Err(refused("Unresolved recovery image pin."));
    }
    image.truncate(size as usize);
    Ok(image)
}

fn same_image(process: RawHandle, expected: &[u16]) -> io::Result<()> {
    let image = process_image(process)?;
    // CSTR_EQUAL is 2. The NT names come from the kernel, including the
    // device path, and are compared with Windows ordinal case folding.
    if unsafe {
        CompareStringOrdinal(
            image.as_ptr(),
            image.len() as i32,
            expected.as_ptr(),
            expected.len() as i32,
            1,
        )
    } != 2
    {
        return Err(refused(
            "The recovery process image differs from the verified worker.",
        ));
    }
    Ok(())
}

fn exited(process: RawHandle, timeout_ms: u32) -> io::Result<bool> {
    match unsafe { WaitForSingleObject(process, timeout_ms) } {
        WAIT_OBJECT_0 => Ok(true),
        WAIT_TIMEOUT => Ok(false),
        _ => Err(io::Error::last_os_error()),
    }
}

fn read_frame<const N: usize>(
    pipe: &mut File,
    peer: RawHandle,
    deadline: Instant,
) -> io::Result<[u8; N]> {
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        if exited(peer, 0)? {
            return Err(refused(
                "The recovery peer exited before granting admission.",
            ));
        }
        let available = pipe_bytes(pipe)?;
        if available > N {
            return Err(refused("The recovery admission frame is oversized."));
        }
        if available == N {
            let mut frame = [0; N];
            // The two unshared pipes have exactly one reader each.
            pipe.read_exact(&mut frame)?;
            return Ok(frame);
        }
        std::thread::sleep(TICK.min(remaining));
    }
}

fn pipe_bytes(pipe: &File) -> io::Result<usize> {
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
    Ok(available as usize)
}

fn require_frame_end(pipe: &File, deadline: Instant) -> io::Result<()> {
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        match pipe_bytes(pipe) {
            Ok(0) => std::thread::sleep(TICK.min(remaining)),
            Ok(_) => return Err(refused("The recovery admission frame has trailing data.")),
            Err(error) if error.raw_os_error() == Some(ERROR_BROKEN_PIPE) => return Ok(()),
            Err(error) => return Err(error),
        }
    }
}

fn launch_binding(recovery: &ReadyRecovery<'_>) -> Result<[u8; BINDING_SIZE]> {
    let (state, root, worker, operation) = recovery.worker_pins();
    let input = format!(
        "{operation}|{}|{}|{}",
        state.identity()?,
        root.identity()?,
        file_identity(worker)?
    );
    let mut binding = [0; BINDING_SIZE];
    if operation <= 0 || input.len() >= BINDING_SIZE {
        return Err(refused("The installed recovery binding is invalid.").into());
    }
    binding[..input.len()].copy_from_slice(input.as_bytes());
    Ok(binding)
}

fn nonce() -> io::Result<[u8; 16]> {
    let mut value = [0; 16];
    let status =
        unsafe { BCryptGenRandom(null_mut(), value.as_mut_ptr(), 16, USE_SYSTEM_PREFERRED_RNG) };
    if status < 0 || value == [0; 16] {
        return Err(io::Error::other("Could not generate a recovery nonce."));
    }
    Ok(value)
}

fn grant_frame(
    binding: [u8; BINDING_SIZE],
    parent: ProcessIdentity,
    child: ProcessIdentity,
    nonce: [u8; 16],
) -> [u8; GRANT_SIZE] {
    let mut grant = [0; GRANT_SIZE];
    grant[..8].copy_from_slice(GRANT);
    grant[8..20].copy_from_slice(&parent.wire());
    grant[20..32].copy_from_slice(&child.wire());
    grant[32..48].copy_from_slice(&nonce);
    grant[48..].copy_from_slice(&binding);
    grant
}

fn parse_grant(
    frame: [u8; GRANT_SIZE],
    parent: ProcessIdentity,
    child: ProcessIdentity,
) -> io::Result<RecoveryGrant> {
    if &frame[..8] != GRANT
        || frame[8..20] != parent.wire()
        || frame[20..32] != child.wire()
        || frame[32..48] == [0; 16]
    {
        return Err(refused(
            "The grant does not name the live recovery processes.",
        ));
    }
    Ok(RecoveryGrant {
        binding: frame[48..].try_into().unwrap(),
    })
}

fn hello_frame(child: ProcessIdentity) -> [u8; 20] {
    let mut frame = [0; 20];
    frame[..8].copy_from_slice(HELLO);
    frame[8..].copy_from_slice(&child.wire());
    frame
}

fn wide_path(path: &Path) -> io::Result<Vec<u16>> {
    let path: Vec<_> = path.as_os_str().encode_wide().collect();
    if path.is_empty() || path.iter().any(|ch| matches!(ch, 0 | 34)) {
        return Err(refused("Invalid recovery image path."));
    }
    Ok(path)
}

fn system_directory(read: unsafe extern "system" fn(*mut u16, u32) -> u32) -> io::Result<Vec<u16>> {
    let mut path = vec![0; 32768];
    let size = unsafe { read(path.as_mut_ptr(), path.len() as u32) } as usize;
    if size == 0 {
        return Err(io::Error::last_os_error());
    }
    if size >= path.len() {
        return Err(refused("Invalid Windows system directory."));
    }
    path.truncate(size + 1);
    Ok(path)
}

fn system_environment() -> io::Result<Vec<u16>> {
    Ok("SystemRoot="
        .encode_utf16()
        .chain(system_directory(GetSystemWindowsDirectoryW)?)
        .chain([0])
        .collect())
}

fn worker_arguments(handles: [RawHandle; 3]) -> io::Result<String> {
    let numbers = handles.map(|handle| handle as usize);
    if numbers.iter().any(|&number| !valid_handle_number(number)) {
        return Err(refused("Invalid inherited recovery handle."));
    }
    let [request, response, parent] = numbers;
    Ok(format!("{MODE} {request} {response} {parent}"))
}

fn create_process(
    image: &Path,
    arguments: &str,
    handles: [RawHandle; 3],
    environment: &[u16],
) -> io::Result<OwnedHandle> {
    let mut application = wide_path(image)?;
    let mut command: Vec<u16> = [34]
        .into_iter()
        .chain(application.iter().copied())
        .chain(format!("\" {arguments}\0").encode_utf16())
        .collect();
    application.push(0);
    let working = system_directory(GetSystemDirectoryW)?;
    // A small Unicode environment avoids inherited compatibility and loader
    // overrides. The pinned worker resolves its own known folder via Win32.
    let mut attributes = Attributes::handle_list(&handles)?;
    let startup = StartupInfoEx {
        size: size_of::<StartupInfoEx>() as u32,
        reserved: null_mut(),
        desktop: null_mut(),
        title: null_mut(),
        dimensions: [0; 7],
        flags: 0,
        show_window: 0,
        reserved_bytes: 0,
        reserved_data: null_mut(),
        standard_handles: [null_mut(); 3],
        attributes: attributes.as_ptr(),
    };
    let mut info = ProcessInformation::default();
    win32(unsafe {
        CreateProcessW(
            application.as_ptr(),
            command.as_mut_ptr(),
            null(),
            null(),
            1,
            EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
            environment.as_ptr().cast(),
            working.as_ptr(),
            (&startup as *const StartupInfoEx).cast(),
            (&mut info as *mut ProcessInformation).cast(),
        )
    })?;
    let process = owned(info.process)?;
    drop(owned(info.thread)?);
    if ProcessIdentity::of(process.as_raw_handle())?.pid != info.pid {
        return Err(refused(
            "The newly created recovery worker handle did not match.",
        ));
    }
    Ok(process)
}

pub(super) struct RecoveryChild {
    process: OwnedHandle,
    identity: ProcessIdentity,
    parent: ProcessIdentity,
    image: Vec<u16>,
    binding: [u8; BINDING_SIZE],
    nonce: [u8; 16],
    deadline: Instant,
    exchange: Option<(File, File)>,
}

impl RecoveryChild {
    /// Create the exact pinned worker. Keep the initial invocation inert and
    /// release its catalog lease before calling `grant`. An early return drops
    /// the grant writer, which makes the child refuse naturally.
    ///
    /// # Safety
    /// The caller must serialize inheriting creates in this process while the
    /// short-lived child-only handle duplicates exist. The initial invocation
    /// must be the installed recovery controller with the fixed shell verb.
    pub(super) unsafe fn create(recovery: &ReadyRecovery<'_>) -> Result<Self> {
        let (state, _, worker, _) = recovery.worker_pins();
        let parent_handle = GetCurrentProcess();
        let parent = ProcessIdentity::of(parent_handle)?;
        let image = file_image(worker)?;
        same_image(parent_handle, &image)?;
        let binding = launch_binding(recovery)?;
        let nonce = nonce()?;
        let (child_read, write) = pipe()?;
        let (read, child_write) = pipe()?;
        let deadline = Instant::now() + LIMIT;
        let process = {
            let inherited = [
                inherit(child_read.as_raw_handle(), None)?,
                inherit(child_write.as_raw_handle(), None)?,
                inherit(
                    parent_handle,
                    Some(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE),
                )?,
            ];
            let handles = inherited.each_ref().map(AsRawHandle::as_raw_handle);
            create_process(
                &state.volume_path()?.join(PAYLOAD),
                &worker_arguments(handles)?,
                handles,
                &system_environment()?,
            )?
        };
        same_image(process.as_raw_handle(), &image)?;
        require_same_owner_session(parent_handle, process.as_raw_handle())?;
        let identity = ProcessIdentity::of(process.as_raw_handle())?;
        Ok(Self {
            process,
            identity,
            parent,
            image,
            binding,
            nonce,
            deadline,
            exchange: Some((write, read)),
        })
    }

    pub(super) fn identity(&self) -> (u32, u64) {
        (self.identity.pid, self.identity.creation)
    }

    /// Call after releasing the catalog lease and recording any admission
    /// required by the surrounding coordinator. The child must acquire its
    /// own fenced recovery authority and revalidate the durable bridge.
    ///
    /// # Safety
    /// The coordinator must have released its catalog lease and recorded
    /// the process identity under the owning recovery admission.
    pub(super) unsafe fn grant(&mut self) -> io::Result<()> {
        self.send_grant()
    }

    /// Qualification has no mutating worker route. The fixture still records
    /// the exact identities outside the catalog before sending its grant.
    #[cfg(yomi_recovery_qualification)]
    pub(super) fn grant_qualification(&mut self) -> io::Result<()> {
        self.send_grant()
    }

    fn send_grant(&mut self) -> io::Result<()> {
        let (mut request, mut response) = self
            .exchange
            .take()
            .ok_or_else(|| refused("Recovery admission was already used."))?;
        let process = self.process.as_raw_handle();
        if read_frame::<20>(&mut response, process, self.deadline)? != hello_frame(self.identity) {
            return Err(refused(
                "The recovery worker replied with the wrong process identity.",
            ));
        }
        require_frame_end(&response, self.deadline)?;
        same_image(process, &self.image)?;
        if ProcessIdentity::of(process)? != self.identity
            || exited(process, 0)?
            || Instant::now() >= self.deadline
        {
            return Err(refused(
                "The admitted recovery worker is no longer available.",
            ));
        }
        // This is the sole write to the new 4096-byte pipe. There can be no
        // prior bytes consuming the buffer, even after a malformed hello.
        request.write_all(&grant_frame(
            self.binding,
            self.parent,
            self.identity,
            self.nonce,
        ))?;
        Ok(())
    }

    /// Observe the exact created worker without ending the process on timeout.
    /// Its exit status does not establish durable recovery postconditions.
    pub(super) fn wait(&self, timeout: Duration) -> io::Result<Option<u32>> {
        let milliseconds = timeout.as_millis().min(u128::from(u32::MAX - 1)) as u32;
        let process = self.process.as_raw_handle();
        if !exited(process, milliseconds)? {
            return Ok(None);
        }
        let mut status = 0;
        win32(unsafe { GetExitCodeProcess(process, &mut status) })?;
        Ok(Some(status))
    }
}

fn valid_handle_number(number: usize) -> bool {
    (4..i32::MAX as usize).contains(&number) && number % 4 == 0
}

fn handle_numbers(args: &[String]) -> io::Result<[RawHandle; 3]> {
    let [mode, request, response, parent] = args else {
        return Err(refused("Invalid recovery worker invocation."));
    };
    if mode != MODE {
        return Err(refused("Invalid recovery worker invocation."));
    }
    let mut handles = [null_mut(); 3];
    for (out, value) in handles.iter_mut().zip([request, response, parent]) {
        let number = value
            .parse::<usize>()
            .map_err(|_| refused("Invalid recovery handle."))?;
        if number.to_string() != *value || !valid_handle_number(number) {
            return Err(refused("Invalid recovery handle."));
        }
        *out = number as RawHandle;
    }
    if handles[0] == handles[1] || handles[..2].contains(&handles[2]) {
        return Err(refused("Duplicate recovery handles."));
    }
    Ok(handles)
}

fn require_inherited(handle: RawHandle) -> io::Result<()> {
    let mut flags = 0;
    win32(unsafe { GetHandleInformation(handle, &mut flags) })?;
    if flags & HANDLE_FLAG_INHERIT == 0 {
        return Err(refused("The recovery handle was not inherited."));
    }
    Ok(())
}

fn require_peer(pipe: RawHandle, parent_pid: u32) -> io::Result<()> {
    let mut server_pid = 0;
    if unsafe { GetFileType(pipe) } != FILE_TYPE_PIPE {
        return Err(refused("Invalid recovery pipe."));
    }
    win32(unsafe { GetNamedPipeServerProcessId(pipe, &mut server_pid) })?;
    if server_pid != parent_pid {
        return Err(refused("The recovery pipe belongs to a different creator."));
    }
    Ok(())
}

/// Process-bound grant before catalog access. The opaque grant still needs
/// to bind to the fresh verified recovery context held by the worker.
pub(super) struct RecoveryGrant {
    binding: [u8; BINDING_SIZE],
}

/// A one-use grant attached to the still-pinned durable bridge. This type
/// conveys process admission only. The caller owns normal lifecycle fencing
/// and catalog verification for mutation.
pub(super) struct AdmittedRecovery<'pins, 'context> {
    recovery: &'pins ReadyRecovery<'context>,
}

impl<'pins, 'context> AdmittedRecovery<'pins, 'context> {
    pub(super) fn recovery(&self) -> &'pins ReadyRecovery<'context> {
        self.recovery
    }
}

impl RecoveryGrant {
    /// Only call inside the dedicated worker entry before any other effects.
    /// Invalid public or forged worker flags supply no admission authority.
    ///
    /// # Safety
    /// The dedicated entry must have no other Rust or native owners of the
    /// private handles and must terminate on refusal. The handles are adopted
    /// and their inheritance bits cleared here.
    pub(super) unsafe fn receive(args: &[String]) -> io::Result<Self> {
        let [request, response, parent] = handle_numbers(args)?;
        for handle in [request, response, parent] {
            require_inherited(handle)?;
        }
        let deadline = Instant::now() + LIMIT;
        let current = unsafe { GetCurrentProcess() };
        let child = ProcessIdentity::of(current)?;
        let peer = ProcessIdentity::of(parent)?;
        if child.pid == peer.pid || exited(parent, 0)? {
            return Err(refused("The recovery controller is unavailable."));
        }
        require_same_owner_session(parent, current)?;
        require_peer(request, peer.pid)?;
        require_peer(response, peer.pid)?;
        same_image(parent, &process_image(current)?)?;
        for handle in [request, response, parent] {
            win32(unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, 0) })?;
        }
        // The worker route owns exactly these inherited handles. Keep the
        // live parent handle until the one grant has been received.
        let mut request = File::from(owned(request)?);
        let mut response = File::from(owned(response)?);
        let parent = owned(parent)?;
        response.write_all(&hello_frame(child))?;
        drop(response);
        let frame = read_frame::<GRANT_SIZE>(&mut request, parent.as_raw_handle(), deadline)?;
        require_frame_end(&request, deadline)?;
        parse_grant(frame, peer, child)
    }

    pub(super) fn bind<'pins, 'context>(
        self,
        recovery: &'pins ReadyRecovery<'context>,
    ) -> Result<AdmittedRecovery<'pins, 'context>> {
        if self.binding != launch_binding(recovery)? {
            return Err(refused("The recovery grant belongs to another bridge.").into());
        }
        let (_, _, worker, _) = recovery.worker_pins();
        same_image(unsafe { GetCurrentProcess() }, &file_image(worker)?)?;
        Ok(AdmittedRecovery { recovery })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Directory;
    use std::env;

    const FIXTURE_ENV: &str = "YOMIKURA_TEST_RECOVERY_WORKER_ARGS";

    #[test]
    fn worker_arguments_admit_only_the_fixed_mode_and_three_distinct_handles() {
        let valid = [MODE, "4", "8", "12"].map(str::to_owned);
        assert!(handle_numbers(&valid).is_ok());
        for malformed in [
            ["recover-bridge", "4", "8", "12"],
            [MODE, "-1", "8", "12"],
            [MODE, "4", "8", "08"],
            [MODE, "4", "8", "0"],
            [MODE, "4", "8", "4"],
            [MODE, "4", "8", "13"],
            [MODE, "4", "8", "2147483648"],
        ] {
            assert!(handle_numbers(&malformed.map(str::to_owned)).is_err());
        }
        assert!(handle_numbers(&valid[..3]).is_err());
    }

    #[test]
    fn grant_is_bound_to_both_exact_process_identities() -> io::Result<()> {
        let parent = ProcessIdentity {
            pid: 9,
            creation: 11,
        };
        let child = ProcessIdentity {
            pid: 21,
            creation: 70,
        };
        let binding = [42; BINDING_SIZE];
        let grant = grant_frame(binding, parent, child, [8; 16]);
        assert_eq!(parse_grant(grant, parent, child)?.binding, binding);
        for offset in [0, 8, 12, 20, 24] {
            let mut forged = grant;
            forged[offset] ^= 1;
            assert!(parse_grant(forged, parent, child).is_err());
        }
        assert!(parse_grant(grant_frame(binding, parent, child, [0; 16]), parent, child).is_err());
        Ok(())
    }

    #[test]
    #[ignore = "runs only as an admitted child fixture"]
    fn recovery_worker_fixture() {
        let Ok(argument_text) = env::var(FIXTURE_ENV) else {
            std::process::exit(95);
        };
        let args: Vec<_> = argument_text.split(' ').map(str::to_owned).collect();
        match unsafe { RecoveryGrant::receive(&args) } {
            Ok(grant) if grant.binding == [17; BINDING_SIZE] => std::process::exit(0),
            Ok(_) => std::process::exit(94),
            Err(error) => {
                eprintln!("Recovery fixture refused admission: {error}");
                std::process::exit(2);
            }
        }
    }

    #[test]
    fn pinned_subprocess_requires_a_process_bound_grant() -> Result<()> {
        let image_path = env::current_exe()?;
        let image_leaf = image_path
            .file_name()
            .and_then(|leaf| leaf.to_str())
            .unwrap();
        let directory = Directory::open(image_path.parent().unwrap())?;
        let image = directory.open_file(image_leaf)?;
        let image_path = directory.volume_path()?.join(image_leaf);
        let expected_image = file_image(&image)?;
        let current = unsafe { GetCurrentProcess() };
        let parent = ProcessIdentity::of(current)?;

        for test in 0..4 {
            let (child_request, request) = pipe()?;
            let (response, child_response) = pipe()?;
            // The special fixture modes only hand the same verified binary a
            // controlled private transport and perform no catalog operations.
            let child = {
                let inherited = [
                    inherit(child_request.as_raw_handle(), None)?,
                    inherit(child_response.as_raw_handle(), None)?,
                    inherit(
                        current,
                        Some(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE),
                    )?,
                ];
                let handles = inherited.each_ref().map(AsRawHandle::as_raw_handle);
                let tail = worker_arguments(handles)?;
                let mut environment = system_environment()?;
                environment.pop();
                environment.extend(format!("{FIXTURE_ENV}={tail}\0\0").encode_utf16());
                create_process(
                    &image_path,
                    "--ignored --exact recovery_worker::tests::recovery_worker_fixture",
                    handles,
                    &environment,
                )?
            };
            drop(child_request);
            drop(child_response);
            same_image(child.as_raw_handle(), &expected_image)?;
            let identity = ProcessIdentity::of(child.as_raw_handle())?;
            let deadline = Instant::now() + LIMIT;
            let mut child = RecoveryChild {
                process: child,
                identity,
                parent,
                image: expected_image.clone(),
                binding: [17; BINDING_SIZE],
                nonce: nonce()?,
                deadline,
                exchange: Some((request, response)),
            };
            if test == 0 {
                unsafe { child.grant()? };
            } else {
                let (mut request, mut response) = child.exchange.take().unwrap();
                assert_eq!(
                    read_frame::<20>(&mut response, child.process.as_raw_handle(), deadline)?,
                    hello_frame(identity)
                );
                require_frame_end(&response, deadline)?;
                match test {
                    1 => {} // Parent closes the writer without granting admission.
                    2 => {
                        let forged = ProcessIdentity {
                            creation: identity.creation ^ 1,
                            ..identity
                        };
                        request.write_all(&grant_frame(
                            child.binding,
                            parent,
                            forged,
                            child.nonce,
                        ))?;
                    }
                    3 => {
                        request.write_all(&grant_frame(
                            child.binding,
                            parent,
                            identity,
                            child.nonce,
                        ))?;
                        request.write_all(&[1])?;
                    }
                    _ => unreachable!(),
                }
            }
            assert_eq!(child.wait(LIMIT)?, Some(if test == 0 { 0 } else { 2 }));
            assert!(unsafe { child.grant() }.is_err());
        }
        Ok(())
    }
}
