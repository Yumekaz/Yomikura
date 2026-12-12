//! Windows desktop child of the lifecycle readiness trial. The coordinator
//! must pin the image and scratch ancestors, create the child in a private
//! LPAC and containment job, and authorize this exact process on the pipe.
//! It must observe the child and its browser process tree exit before
//! recording a verified trial.

#[path = "lifecycle/probe_acl.rs"]
mod probe_acl;

use std::{
    env,
    ffi::{c_void, OsStr, OsString},
    fs::{File, OpenOptions},
    io::{self, Read, Write},
    mem::size_of,
    os::windows::{
        ffi::OsStrExt,
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle},
    },
    path::{Path, PathBuf},
    ptr::null_mut,
    sync::mpsc::{self, Receiver, TryRecvError},
    time::{Duration, Instant},
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::Win32::{
    Foundation::{FILETIME, HWND, RECT},
    System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
    UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, TranslateMessage, MSG,
        PM_REMOVE, WM_QUIT, WS_POPUP,
    },
};
use windows_core::{Interface, PCWSTR, PWSTR};

const MODE: &str = "--lifecycle-startup-probe-v1";
const REQUEST: &[u8; 8] = b"YKP1REQ1";
const ACK: &[u8; 8] = b"YKP1ACK1";
const LIMIT: Duration = Duration::from_secs(15);
const ORIGIN: &str = "about:blank";

const INHERIT: u32 = 1;
const FILE_TYPE_DISK: u32 = 1;
const FILE_TYPE_PIPE: u32 = 3;
const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
const FILE_ATTRIBUTE_TAG_INFO: i32 = 9;
const FILE_ID_INFO: i32 = 18;
const DRIVE_FIXED: u32 = 3;
const TOKEN_QUERY: u32 = 8;
const TOKEN_CAPABILITIES: i32 = 30;
const TOKEN_APP_CONTAINER_SID: i32 = 31;
const TOKEN_IS_LESS_PRIVILEGED_APP_CONTAINER: i32 = 46;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

#[derive(Default, PartialEq, Eq)]
#[repr(C)]
struct FileId {
    volume: u64,
    id: [u8; 16],
}

#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> RawHandle;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> RawHandle;
    fn GetProcessTimes(
        process: RawHandle,
        creation: *mut FILETIME,
        exit: *mut FILETIME,
        kernel: *mut FILETIME,
        user: *mut FILETIME,
    ) -> i32;
    fn GetHandleInformation(handle: RawHandle, flags: *mut u32) -> i32;
    fn SetHandleInformation(handle: RawHandle, mask: u32, flags: u32) -> i32;
    fn GetFileType(handle: RawHandle) -> u32;
    fn GetFileInformationByHandleEx(
        handle: RawHandle,
        class: i32,
        out: *mut c_void,
        size: u32,
    ) -> i32;
    fn GetFinalPathNameByHandleW(handle: RawHandle, path: *mut u16, size: u32, flags: u32) -> u32;
    fn GetDriveTypeW(root: *const u16) -> u32;
    fn PeekNamedPipe(
        pipe: RawHandle,
        buffer: *mut c_void,
        length: u32,
        read: *mut u32,
        available: *mut u32,
        message: *mut u32,
    ) -> i32;
}

#[link(name = "advapi32")]
extern "system" {
    fn OpenProcessToken(process: RawHandle, want: u32, token: *mut RawHandle) -> i32;
    fn GetTokenInformation(
        token: RawHandle,
        class: i32,
        out: *mut c_void,
        size: u32,
        returned: *mut u32,
    ) -> i32;
    fn EqualSid(a: *const c_void, b: *const c_void) -> i32;
    fn FreeSid(sid: *mut c_void) -> *mut c_void;
}

#[link(name = "userenv")]
extern "system" {
    fn DeriveAppContainerSidFromAppContainerName(name: *const u16, sid: *mut *mut c_void) -> i32;
}

fn refused() -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, "Readiness trial refused.")
}

fn ok(value: i32) -> io::Result<()> {
    if value == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn win(result: windows_core::Result<()>) -> io::Result<()> {
    result.map_err(io::Error::other)
}

pub fn dispatch(mut args: impl Iterator<Item = OsString>) -> Option<i32> {
    if args.next().as_deref() != Some(OsStr::new(MODE)) {
        return None;
    }
    let mut stage = 2;
    Some(match run(args, &mut stage) {
        Ok(()) => 0,
        Err(_) if stage == 2 => 2,
        Err(error) => {
            // Keep failure diagnostics numeric. No paths or untrusted text
            // leave the isolated process.
            let detail = error
                .raw_os_error()
                .or_else(|| {
                    error
                        .get_ref()?
                        .downcast_ref::<windows_core::Error>()
                        .map(|e| e.code().0)
                })
                .unwrap_or(0);
            (stage << 16) | (detail & 0xffff)
        }
    })
}

fn wire_handles(mut args: impl Iterator<Item = OsString>) -> io::Result<[RawHandle; 3]> {
    let mut handles = [null_mut(); 3];
    for handle in &mut handles {
        let argument = args.next().ok_or_else(refused)?;
        let text = argument.to_str().ok_or_else(refused)?;
        if text.is_empty() || !text.bytes().all(|value| value.is_ascii_digit()) {
            return Err(refused());
        }
        let number = text.parse::<usize>().map_err(|_| refused())?;
        // Windows handles use the low 32 bits. Reject pseudo-handle values.
        if !(4..i32::MAX as usize).contains(&number) || number % 4 != 0 {
            return Err(refused());
        }
        *handle = number as RawHandle;
    }
    if args.next().is_some() || handles[0] == handles[1] || handles[..2].contains(&handles[2]) {
        return Err(refused());
    }
    Ok(handles)
}

fn inherited_handle(handle: RawHandle, file_type: u32) -> io::Result<OwnedHandle> {
    let mut flags = 0;
    unsafe {
        ok(GetHandleInformation(handle, &mut flags))?;
        if flags & INHERIT == 0 || GetFileType(handle) != file_type {
            return Err(refused());
        }
        // Prevent WebView2 runtime processes from inheriting the control pipes
        // or the directory handle.
        ok(SetHandleInformation(handle, INHERIT, 0))?;
        Ok(OwnedHandle::from_raw_handle(handle))
    }
}

fn token_value<T: Default>(token: RawHandle, class: i32) -> io::Result<T> {
    let mut result = T::default();
    let mut length = 0;
    unsafe {
        ok(GetTokenInformation(
            token,
            class,
            (&mut result as *mut T).cast(),
            size_of::<T>() as u32,
            &mut length,
        ))?;
    }
    Ok(result)
}

fn require_lpac(token: RawHandle) -> io::Result<()> {
    let container: u32 = token_value(token, 29)?;
    probe_acl::require_restricted(
        token,
        token_value(token, TOKEN_IS_LESS_PRIVILEGED_APP_CONTAINER),
    )?;
    // TOKEN_GROUPS contains pointers into this buffer. Keep it in place.
    let mut capabilities = [0usize; 16];
    let mut bytes = 0;
    unsafe {
        ok(GetTokenInformation(
            token,
            TOKEN_CAPABILITIES,
            capabilities.as_mut_ptr().cast(),
            size_of::<[usize; 16]>() as u32,
            &mut bytes,
        ))?;
    }
    probe_acl::require_capabilities(&capabilities)?;
    if container != 1 {
        return Err(refused());
    }
    Ok(())
}

fn require_run_sid(token: RawHandle, nonce: &[u8; 16]) -> io::Result<()> {
    // TokenAppContainerSid stores a pointer to SID bytes in the same buffer.
    // Read it here while that original allocation remains live.
    let mut buffer = [0usize; 16];
    let mut bytes = 0;
    let hex: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
    let name: Vec<u16> = format!("Yomikura.StartupProbe.{hex}")
        .encode_utf16()
        .chain([0])
        .collect();
    let mut expected = null_mut();
    unsafe {
        ok(GetTokenInformation(
            token,
            TOKEN_APP_CONTAINER_SID,
            buffer.as_mut_ptr().cast(),
            size_of::<[usize; 16]>() as u32,
            &mut bytes,
        ))?;
        if buffer[0] == 0
            || DeriveAppContainerSidFromAppContainerName(name.as_ptr(), &mut expected) < 0
            || expected.is_null()
        {
            return Err(refused());
        }
        let matches = EqualSid(buffer[0] as *const c_void, expected) != 0;
        FreeSid(expected);
        if !matches {
            return Err(refused());
        }
    }
    Ok(())
}

fn process_token(process: RawHandle) -> io::Result<OwnedHandle> {
    let mut token = null_mut();
    unsafe {
        ok(OpenProcessToken(
            process,
            TOKEN_QUERY | probe_acl::TOKEN_DUPLICATE,
            &mut token,
        ))?;
        Ok(OwnedHandle::from_raw_handle(token))
    }
}

fn creation_time(process: RawHandle) -> io::Result<u64> {
    let [mut created, mut exit, mut kernel, mut user] = [FILETIME::default(); 4];
    unsafe {
        ok(GetProcessTimes(
            process,
            &mut created,
            &mut exit,
            &mut kernel,
            &mut user,
        ))?;
    }
    Ok((u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime))
}

fn read_frame<const N: usize>(pipe: &mut File, deadline: Instant) -> io::Result<[u8; N]> {
    loop {
        let mut available = 0;
        unsafe {
            ok(PeekNamedPipe(
                pipe.as_raw_handle(),
                null_mut(),
                0,
                null_mut(),
                &mut available,
                null_mut(),
            ))?;
        }
        if available as usize > N {
            return Err(refused());
        }
        if available as usize == N {
            let mut data = [0; N];
            pipe.read_exact(&mut data)?;
            return Ok(data);
        }
        if Instant::now() >= deadline {
            return Err(io::ErrorKind::TimedOut.into());
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn file_info<T: Default>(handle: RawHandle, class: i32) -> io::Result<T> {
    let mut info = T::default();
    unsafe {
        ok(GetFileInformationByHandleEx(
            handle,
            class,
            (&mut info as *mut T).cast(),
            size_of::<T>() as u32,
        ))?;
    }
    Ok(info)
}

fn check_profile(handle: RawHandle, expected: &FileId) -> io::Result<()> {
    let [attributes, _]: [u32; 2] = file_info(handle, FILE_ATTRIBUTE_TAG_INFO)?;
    if attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)
        != FILE_ATTRIBUTE_DIRECTORY
        || &file_info::<FileId>(handle, FILE_ID_INFO)? != expected
    {
        return Err(refused());
    }
    Ok(())
}

fn profile_path(handle: RawHandle, expected: &FileId, stage: &mut i32) -> io::Result<PathBuf> {
    check_profile(handle, expected)?;
    // The coordinator sets the working directory at process creation.
    // Resolve only the volume-relative name from the handle. Mapping a
    // volume to DOS names can require rights the LPAC deliberately lacks.
    const FILE_NAME_OPENED: u32 = 8;
    const VOLUME_NAME_NONE: u32 = 4;
    *stage = 30;
    let mut relative = vec![0u16; 32768];
    let length = unsafe {
        GetFinalPathNameByHandleW(
            handle,
            relative.as_mut_ptr(),
            relative.len() as u32,
            FILE_NAME_OPENED | VOLUME_NAME_NONE,
        )
    } as usize;
    if length == 0 {
        return Err(io::Error::last_os_error());
    }
    *stage = 31;
    let path = env::current_dir()?;
    let dos: Vec<_> = path.as_os_str().encode_wide().collect();
    if length >= relative.len()
        || dos.len() < 4
        || !u8::try_from(dos[0]).is_ok_and(|c| c.is_ascii_alphabetic())
        || dos[1..3] != [58, 92]
        || dos[2..] != relative[..length]
    {
        return Err(refused());
    }
    let drive = [dos[0], dos[1], dos[2], 0];
    if unsafe { GetDriveTypeW(drive.as_ptr()) } != DRIVE_FIXED {
        return Err(refused());
    }
    *stage = 32;
    let opened = reopen_profile(&path)?;
    check_profile(opened.as_raw_handle(), expected)?;
    *stage = 33;
    if path.read_dir()?.next().is_some() {
        return Err(refused());
    }
    Ok(path)
}

fn reopen_profile(path: &Path) -> io::Result<File> {
    OpenOptions::new()
        .access_mode(0x80) // FILE_READ_ATTRIBUTES
        .share_mode(3) // FILE_SHARE_READ | FILE_SHARE_WRITE
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
}

fn scrub_environment(profile: &Path) {
    for (name, _) in env::vars_os() {
        if name
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("WEBVIEW2_")
        {
            env::remove_var(name);
        }
    }
    // The loader gives this setting precedence over the matching explicit
    // option. The coordinator also refuses external WebView2 policy overrides.
    env::set_var("WEBVIEW2_USER_DATA_FOLDER", profile);
    env::set_var("TEMP", profile);
    env::set_var("TMP", profile);
}

fn run(args: impl Iterator<Item = OsString>, stage: &mut i32) -> io::Result<()> {
    let deadline = Instant::now() + LIMIT;
    let process = unsafe { GetCurrentProcess() };
    let token = process_token(process)?;
    // Verify containment before adopting any handles supplied by argv or
    // starting COM. A direct invocation outside LPAC has no side effects.
    require_lpac(token.as_raw_handle())?;
    *stage = 10;
    let [request, response, directory] = wire_handles(args)?;
    let mut request = File::from(inherited_handle(request, FILE_TYPE_PIPE)?);
    let mut response = File::from(inherited_handle(response, FILE_TYPE_PIPE)?);
    let directory = inherited_handle(directory, FILE_TYPE_DISK)?;

    *stage = 11;
    let frame = read_frame::<60>(&mut request, deadline)?;
    if &frame[..8] != REQUEST
        || frame[8..12] != std::process::id().to_le_bytes()
        || frame[12..20] != creation_time(process)?.to_le_bytes()
    {
        return Err(refused());
    }
    let nonce: [u8; 16] = frame[20..36].try_into().unwrap();
    if nonce == [0; 16] {
        return Err(refused());
    }
    *stage = 12;
    require_run_sid(token.as_raw_handle(), &nonce)?;
    let expected = FileId {
        volume: u64::from_le_bytes(frame[36..44].try_into().unwrap()),
        id: frame[44..60].try_into().unwrap(),
    };
    *stage = 13;
    let profile = profile_path(directory.as_raw_handle(), &expected, stage)?;
    *stage = 14;
    env::set_current_dir(&profile)?;
    scrub_environment(&profile);

    *stage = 15;
    let _com = Com::new()?;
    *stage = 16;
    let window = Window::new()?;
    *stage = 17;
    let environment = webview_environment(&profile, deadline)?;
    *stage = 18;
    verify_effective_profile(&environment, &profile, &expected)?;
    *stage = 19;
    let controller = create_controller(&environment, window.0, deadline, stage)?;
    *stage = 27;
    let webview = unsafe { controller.0.CoreWebView2().map_err(io::Error::other)? };

    *stage = 20;
    let mut pid = 0;
    unsafe { win(webview.BrowserProcessId(&mut pid))? };
    if pid == 0 || pid == std::process::id() {
        return Err(refused());
    }
    let browser = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if browser.is_null() {
        return Err(io::Error::last_os_error());
    }
    let browser = unsafe { OwnedHandle::from_raw_handle(browser) };
    let browser_created = creation_time(browser.as_raw_handle())?;
    if browser_created < creation_time(process)? {
        return Err(refused());
    }
    *stage = 21;
    let browser_token = process_token(browser.as_raw_handle())?;
    require_lpac(browser_token.as_raw_handle())?;
    require_run_sid(browser_token.as_raw_handle(), &nonce)?;
    *stage = 22;
    render_probe(&environment, &webview, deadline)?;

    *stage = 23;
    let mut acknowledgement = [0; 36];
    acknowledgement[..8].copy_from_slice(ACK);
    acknowledgement[8..24].copy_from_slice(&nonce);
    acknowledgement[24..28].copy_from_slice(&pid.to_le_bytes());
    acknowledgement[28..].copy_from_slice(&browser_created.to_le_bytes());
    response.write_all(&acknowledgement)?;
    // Remain live until the coordinator has verified the exact browser
    // process and its containment. The pipe is private to those two processes.
    if read_frame::<1>(&mut request, deadline)? != [1] {
        return Err(refused());
    }
    unsafe { win(controller.0.Close()) }
}

struct Com;

impl Com {
    fn new() -> io::Result<Self> {
        unsafe {
            let result = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            if result.is_err() {
                return Err(io::Error::from_raw_os_error(result.0));
            }
        };
        Ok(Self)
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

struct Window(HWND);

impl Window {
    fn new() -> io::Result<Self> {
        let hwnd = unsafe {
            CreateWindowExW(
                Default::default(),
                windows::core::w!("Static"),
                windows::core::w!(""),
                WS_POPUP,
                0,
                0,
                64,
                64,
                None,
                None,
                None,
                None,
            )
            .map_err(io::Error::other)?
        };
        Ok(Self(hwnd))
    }
}

impl Drop for Window {
    fn drop(&mut self) {
        unsafe {
            let _ = DestroyWindow(self.0);
        }
    }
}

struct Controller(ICoreWebView2Controller);

impl Drop for Controller {
    fn drop(&mut self) {
        unsafe {
            let _ = self.0.Close();
        }
    }
}

fn wait_with_pump<T>(reply: Receiver<io::Result<T>>, deadline: Instant) -> io::Result<T> {
    loop {
        match reply.try_recv() {
            Ok(result) => return result,
            Err(TryRecvError::Disconnected) => return Err(refused()),
            Err(TryRecvError::Empty) => {}
        }
        if Instant::now() >= deadline {
            return Err(io::ErrorKind::TimedOut.into());
        }
        let mut message = MSG::default();
        unsafe {
            if PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_QUIT {
                    return Err(refused());
                }
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
                continue;
            }
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn webview_environment(profile: &Path, deadline: Instant) -> io::Result<ICoreWebView2Environment> {
    let path: Vec<_> = profile.as_os_str().encode_wide().chain([0]).collect();
    let options = CoreWebView2EnvironmentOptions::default();
    let (tx, rx) = mpsc::channel();
    unsafe {
        options.set_exclusive_user_data_folder_access(true);
        options.set_allow_single_sign_on_using_os_primary_account(false);
        options.set_are_browser_extensions_enabled(false);
        options.set_is_custom_crash_reporting_enabled(true);
        options.set_release_channels(COREWEBVIEW2_RELEASE_CHANNELS_STABLE);
        options.set_additional_browser_arguments("--disable-background-networking".into());
        let options: ICoreWebView2EnvironmentOptions = options.into();
        let handler = CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(
            move |status, environment| {
                let _ = tx.send(win(status).and_then(|()| environment.ok_or_else(refused)));
                Ok(())
            },
        ));
        // Only a separately compiled COM feasibility run may select the
        // preverified machine runtime by build-time version. No caller or
        // inherited environment can supply a path.
        #[cfg(yomi_probe_com)]
        let folder = option_env!("YOMIKURA_PROBE_EVERGREEN_VERSION")
            .map(|version| {
                if version.split('.').count() != 4
                    || version.split('.').any(|part| {
                        part.parse::<u16>().map(|v| v.to_string()).as_deref() != Ok(part)
                    })
                {
                    return Err(refused());
                }
                Ok(
                    format!(r"C:\Program Files (x86)\Microsoft\EdgeWebView\Application\{version}")
                        .encode_utf16()
                        .chain([0])
                        .collect::<Vec<_>>(),
                )
            })
            .transpose()?;
        #[cfg(yomi_probe_com)]
        let browser = folder
            .as_ref()
            .map_or(PCWSTR::null(), |value| PCWSTR(value.as_ptr()));
        #[cfg(not(yomi_probe_com))]
        let browser = PCWSTR::null();
        win(CreateCoreWebView2EnvironmentWithOptions(
            browser,
            PCWSTR(path.as_ptr()),
            &options,
            &handler,
        ))?;
    }
    wait_with_pump(rx, deadline)
}

fn verify_effective_profile(
    environment: &ICoreWebView2Environment,
    profile: &Path,
    expected: &FileId,
) -> io::Result<()> {
    let environment: ICoreWebView2Environment7 = environment.cast().map_err(io::Error::other)?;
    let mut actual = PWSTR::null();
    unsafe { win(environment.UserDataFolder(&mut actual))? };
    let actual = CoTaskMemPWSTR::from(actual).to_string();
    let actual = actual.strip_prefix(r"\\?\").unwrap_or(&actual);
    // Compare names before opening anything. An override must never cause a
    // profile lookup outside the coordinator-authorized directory.
    if Some(actual) != profile.to_str() {
        return Err(refused());
    }
    let opened = reopen_profile(profile)?;
    check_profile(opened.as_raw_handle(), expected)
}

fn create_controller(
    environment: &ICoreWebView2Environment,
    window: HWND,
    deadline: Instant,
    stage: &mut i32,
) -> io::Result<Controller> {
    let (tx, rx) = mpsc::channel();
    let handler = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
        move |status, controller| {
            let _ =
                tx.send(win(status).and_then(|()| controller.map(Controller).ok_or_else(refused)));
            Ok(())
        },
    ));
    // WebView2 and this crate depend on different windows-rs versions.
    // Both use a transparent HWND wrapper around the Win32 pointer.
    unsafe {
        win(environment.CreateCoreWebView2Controller(std::mem::transmute(window), &handler))?
    };
    *stage = 25;
    let controller = wait_with_pump(rx, deadline)?;
    *stage = 26;
    unsafe {
        win(controller.0.SetBounds(std::mem::transmute(RECT {
            left: 0,
            top: 0,
            right: 64,
            bottom: 64,
        })))?;
    }
    Ok(controller)
}

fn render_probe(
    environment: &ICoreWebView2Environment,
    webview: &ICoreWebView2,
    deadline: Instant,
) -> io::Result<()> {
    let (tx, rx) = mpsc::channel();
    let renderer_nonce = uuid::Uuid::new_v4().simple().to_string();
    let expected = format!("ready:{renderer_nonce}");
    let source = format!(
        "<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy \
        content=\"default-src 'none'; script-src 'nonce-{renderer_nonce}'; base-uri 'none'; form-action 'none'\">\
        <title>Yomikura readiness</title><main id=ready>ready</main><script nonce={renderer_nonce}>\
        addEventListener('load', () => {{\
            if (location.href === 'about:blank' && location.origin === 'null') {{\
                chrome.webview.postMessage(document.getElementById('ready').textContent + ':{renderer_nonce}');\
            }}\
        }}, {{once: true}});</script>"
    );
    // Keep the operation nonce on the native pipe. The renderer receives an
    // independent, one-time challenge with no filesystem/network authority.
    let html: Vec<_> = source.encode_utf16().chain([0]).collect();
    unsafe {
        let settings = webview.Settings().map_err(io::Error::other)?;
        win(settings.SetAreHostObjectsAllowed(false))?;
        win(settings.SetAreDevToolsEnabled(false))?;
        win(settings.SetAreDefaultContextMenusEnabled(false))?;
        win(settings.SetAreDefaultScriptDialogsEnabled(false))?;

        let mut token = 0;
        let navigation = NavigationStartingEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                let mut uri = PWSTR::null();
                args.Uri(&mut uri)?;
                args.SetCancel(CoTaskMemPWSTR::from(uri).to_string() != ORIGIN)?;
            }
            Ok(())
        }));
        win(webview.add_NavigationStarting(&navigation, &mut token))?;
        let frames = NavigationStartingEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                args.SetCancel(true)?;
            }
            Ok(())
        }));
        win(webview.add_FrameNavigationStarting(&frames, &mut token))?;
        let windows = NewWindowRequestedEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                args.SetHandled(true)?;
            }
            Ok(())
        }));
        win(webview.add_NewWindowRequested(&windows, &mut token))?;
        let downloads = DownloadStartingEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                args.SetCancel(true)?;
                args.SetHandled(true)?;
            }
            Ok(())
        }));
        let download_control: ICoreWebView2_4 = webview.cast().map_err(io::Error::other)?;
        win(download_control.add_DownloadStarting(&downloads, &mut token))?;
        let external = LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                args.SetCancel(true)?;
            }
            Ok(())
        }));
        let external_control: ICoreWebView2_18 = webview.cast().map_err(io::Error::other)?;
        win(external_control.add_LaunchingExternalUriScheme(&external, &mut token))?;

        let denied = environment
            .CreateWebResourceResponse(None, 403, windows_core::w!("Forbidden"), PCWSTR::null())
            .map_err(io::Error::other)?;
        let resources = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                args.SetResponse(&denied)?;
            }
            Ok(())
        }));
        win(webview.add_WebResourceRequested(&resources, &mut token))?;
        let resource_control: ICoreWebView2_22 = webview.cast().map_err(io::Error::other)?;
        win(
            resource_control.AddWebResourceRequestedFilterWithRequestSourceKinds(
                windows_core::w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            ),
        )?;

        let fail = tx.clone();
        let failure = ProcessFailedEventHandler::create(Box::new(move |_, _| {
            let _ = fail.send(Err(refused()));
            Ok(())
        }));
        win(webview.add_ProcessFailed(&failure, &mut token))?;
        let message = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            let result = args
                .and_then(|args| {
                    let mut origin = PWSTR::null();
                    let mut message = PWSTR::null();
                    args.Source(&mut origin).ok()?;
                    let origin = CoTaskMemPWSTR::from(origin);
                    args.TryGetWebMessageAsString(&mut message).ok()?;
                    let message = CoTaskMemPWSTR::from(message);
                    (origin.to_string() == ORIGIN && message.to_string() == expected).then_some(())
                })
                .ok_or_else(refused);
            let _ = tx.send(result);
            Ok(())
        }));
        win(webview.add_WebMessageReceived(&message, &mut token))?;
        win(webview.NavigateToString(PCWSTR(html.as_ptr())))?;
    }
    wait_with_pump(rx, deadline)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args<const N: usize>(array: [&str; N]) -> impl Iterator<Item = OsString> + '_ {
        array.into_iter().map(OsString::from)
    }

    #[test]
    fn only_the_explicit_first_argument_selects_the_probe() {
        assert_eq!(dispatch(args([])), None);
        assert_eq!(dispatch(args(["--open=library", MODE])), None);
        assert_eq!(dispatch(args([MODE])), Some(2));
    }

    #[test]
    fn malformed_or_duplicate_handles_are_refused() {
        for invalid in [
            ["4", "4", "12"],
            ["4", "8", "4"],
            ["4", "8", "-1"],
            ["4", "0", "12"],
            ["7", "8", "12"],
            ["4", "8", "0xC"],
        ] {
            assert!(wire_handles(args(invalid)).is_err(), "{invalid:?}");
        }
        assert!(wire_handles(args(["4", "8"])).is_err());
        assert!(wire_handles(args(["4", "8", "12", "16"])).is_err());
        assert_eq!(
            wire_handles(args(["4", "8", "12"])).unwrap(),
            [4 as RawHandle, 8 as RawHandle, 12 as RawHandle],
        );
    }
}
