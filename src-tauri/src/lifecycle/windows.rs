use std::ffi::c_void;
use std::fs::File;
use std::io::{self, Read, Seek};
use std::os::windows::ffi::OsStringExt;
use std::path::PathBuf;
use std::ptr::{null, null_mut};

#[repr(C)]
struct Guid(u32, u16, u16, [u8; 8]);

const LOCAL: Guid = Guid(
    0xf1b32785,
    0x6fba,
    0x4fcf,
    [0x9d, 0x55, 0x7b, 0x8e, 0x7f, 0x15, 0x70, 0x91],
);
const ROAMING: Guid = Guid(
    0x3eb685db,
    0x65f9,
    0x4cf6,
    [0xa0, 0x3a, 0xe3, 0xef, 0x65, 0x72, 0x9f, 0x3d],
);
pub const MAX_PACKAGE_FILE: u64 = 256 * 1024 * 1024;

#[link(name = "shell32")]
extern "system" {
    fn SHGetKnownFolderPath(
        id: *const Guid,
        flags: u32,
        token: *mut c_void,
        path: *mut *mut u16,
    ) -> i32;
}
#[link(name = "ole32")]
extern "system" {
    fn CoTaskMemFree(ptr: *mut c_void);
}
#[link(name = "bcrypt")]
extern "system" {
    fn BCryptOpenAlgorithmProvider(
        handle: *mut *mut c_void,
        id: *const u16,
        implementation: *const u16,
        flags: u32,
    ) -> i32;
    fn BCryptHash(
        handle: *mut c_void,
        key: *const u8,
        key_size: u32,
        bytes: *const u8,
        size: u32,
        out: *mut u8,
        out_size: u32,
    ) -> i32;
    fn BCryptCloseAlgorithmProvider(handle: *mut c_void, flags: u32) -> i32;
}
#[link(name = "advapi32")]
extern "system" {
    fn RegGetValueW(
        key: isize,
        subkey: *const u16,
        name: *const u16,
        flags: u32,
        kind: *mut u32,
        data: *mut c_void,
        bytes: *mut u32,
    ) -> i32;
    fn RegOpenKeyExW(
        key: isize,
        subkey: *const u16,
        options: u32,
        access: u32,
        opened: *mut isize,
    ) -> i32;
    fn RegCloseKey(key: isize) -> i32;
    fn RegEnumKeyExW(
        key: isize,
        index: u32,
        name: *mut u16,
        length: *mut u32,
        reserved: *mut u32,
        class: *mut u16,
        class_length: *mut u32,
        written_at: *mut c_void,
    ) -> i32;
}

pub fn appdata(roaming: bool) -> io::Result<PathBuf> {
    let mut raw = null_mut();
    let code = unsafe {
        SHGetKnownFolderPath(
            if roaming { &ROAMING } else { &LOCAL },
            0,
            null_mut(),
            &mut raw,
        )
    };
    if code < 0 || raw.is_null() {
        return Err(io::Error::other(format!(
            "Windows could not resolve the user data folder ({code:#x})."
        )));
    }
    let mut len = 0;
    unsafe {
        while *raw.add(len) != 0 {
            len += 1;
        }
        let path = PathBuf::from(std::ffi::OsString::from_wide(std::slice::from_raw_parts(
            raw, len,
        )));
        CoTaskMemFree(raw.cast());
        Ok(path)
    }
}

const HKCU: isize = 0x80000001u32 as i32 as isize;
const HKLM: isize = 0x80000002u32 as i32 as isize;
const UNINSTALL_PARENT: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
const YOMIKURA_UNINSTALL_KEY: &str =
    "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Yomikura";
const YOMIKURA_INSTALL_KEY: &str = "Software\\yomikura\\Yomikura";

fn registry_string(
    key: isize,
    subkey: &str,
    name: &str,
    view_flag: u32,
) -> io::Result<Option<String>> {
    let subkey: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let name: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut value = vec![0u16; 32768];
    let mut size = (value.len() * 2) as u32;
    // REG_SZ only. Expansion and registry command execution are never used.
    let error = unsafe {
        RegGetValueW(
            key,
            subkey.as_ptr(),
            name.as_ptr(),
            view_flag | 2,
            null_mut(),
            value.as_mut_ptr().cast(),
            &mut size,
        )
    };
    match error {
        0 if size >= 2 && size % 2 == 0 => {
            let value = &value[..size as usize / 2 - 1];
            if value.contains(&0) {
                return Err(io::Error::other("Invalid Windows uninstall record."));
            }
            String::from_utf16(value)
                .map(Some)
                .map_err(io::Error::other)
        }
        2 => Ok(None),
        0 => Err(io::Error::other("Invalid Windows uninstall record.")),
        _ => Err(io::Error::from_raw_os_error(error)),
    }
}

pub fn uninstall_string(name: &str) -> io::Result<Option<String>> {
    registry_string(HKCU, YOMIKURA_UNINSTALL_KEY, name, 0x10000)
}

fn registry_key_exists(key: isize, subkey: &str, view_flag: u32) -> io::Result<bool> {
    let subkey: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let mut opened = 0;
    // KEY_QUERY_VALUE plus explicit WOW64 view. This obtains no write access.
    let status = unsafe { RegOpenKeyExW(key, subkey.as_ptr(), 0, view_flag | 1, &mut opened) };
    match status {
        0 => {
            unsafe { RegCloseKey(opened) };
            Ok(true)
        }
        2 => Ok(false),
        _ => Err(io::Error::from_raw_os_error(status)),
    }
}

/// A readiness trial must not honor enterprise redirects or debugging
/// configuration. Read both scopes and views, without changing policy.
#[allow(dead_code)]
pub(super) fn require_probe_webview_policy_clear() -> io::Result<()> {
    let prefix = r"Software\Policies\Microsoft\Edge\WebView2";
    for hive in [HKLM, HKCU] {
        for view in [0x0100, 0x0200] {
            for name in [
                "BrowserExecutableFolder",
                "ChannelSearchKind",
                "ReleaseChannels",
                "AdditionalBrowserArguments",
                "UserDataFolder",
            ] {
                if registry_key_exists(hive, &format!("{prefix}\\{name}"), view)? {
                    return Err(io::Error::new(
                        io::ErrorKind::PermissionDenied,
                        "WebView2 policy overrides prevent an isolated startup trial.",
                    ));
                }
            }
        }
    }
    Ok(())
}

struct RegistryReadKey(isize);

impl Drop for RegistryReadKey {
    fn drop(&mut self) {
        unsafe { RegCloseKey(self.0) };
    }
}

fn prior_wix_registration(open_view: u32, value_view: u32) -> io::Result<bool> {
    let parent: Vec<u16> = UNINSTALL_PARENT
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let mut key = 0;
    // KEY_ENUMERATE_SUB_KEYS. A possible competing MSI is evidence to refuse,
    // never permission to execute a command or mutate the registration.
    let status = unsafe { RegOpenKeyExW(HKLM, parent.as_ptr(), 0, open_view | 8, &mut key) };
    let key = match status {
        0 => RegistryReadKey(key),
        2 => return Ok(false),
        _ => return Err(io::Error::from_raw_os_error(status)),
    };
    for index in 0..4096 {
        let mut name = [0u16; 256];
        let mut len = name.len() as u32;
        let status = unsafe {
            RegEnumKeyExW(
                key.0,
                index,
                name.as_mut_ptr(),
                &mut len,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
            )
        };
        match status {
            0 => (),
            259 => return Ok(false), // ERROR_NO_MORE_ITEMS
            _ => return Err(io::Error::from_raw_os_error(status)),
        }
        let name = String::from_utf16(&name[..len as usize]).map_err(io::Error::other)?;
        if name.len() != 38 || !name.starts_with('{') || !name.ends_with('}') {
            continue;
        }
        let subkey = format!("{UNINSTALL_PARENT}\\{name}");
        if registry_string(HKLM, &subkey, "DisplayName", value_view)?.as_deref() == Some("Yomikura")
            && registry_string(HKLM, &subkey, "Publisher", value_view)?
                .is_some_and(|publisher| publisher.eq_ignore_ascii_case("yomikura"))
        {
            return Ok(true);
        }
    }
    Err(io::Error::other(
        "Windows could not complete the legacy registration census.",
    ))
}

#[allow(dead_code)]
pub(super) fn legacy_registration() -> io::Result<super::legacy_bridge::Registration> {
    const WIN64_OPEN: u32 = 0x0100;
    const WIN32_OPEN: u32 = 0x0200;
    const WIN64_VALUE: u32 = 0x10000;
    const WIN32_VALUE: u32 = 0x20000;
    for (view, value_view) in [(WIN64_OPEN, WIN64_VALUE), (WIN32_OPEN, WIN32_VALUE)] {
        if registry_key_exists(HKLM, YOMIKURA_UNINSTALL_KEY, view)?
            || registry_key_exists(HKLM, YOMIKURA_INSTALL_KEY, view)?
            || prior_wix_registration(view, value_view)?
        {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "A machine-wide registration conflicts with the per-user bridge.",
            ));
        }
    }
    let read_view = |flag| -> io::Result<super::legacy_bridge::Registration> {
        if registry_string(HKCU, YOMIKURA_UNINSTALL_KEY, "QuietUninstallString", flag)?.is_some() {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "The legacy registration has an additional uninstall command.",
            ));
        }
        let required = |key, name| {
            registry_string(HKCU, key, name, flag)?.ok_or_else(|| {
                io::Error::new(
                    io::ErrorKind::NotFound,
                    "The public legacy registration is incomplete.",
                )
            })
        };
        Ok(super::legacy_bridge::Registration {
            display_name: required(YOMIKURA_UNINSTALL_KEY, "DisplayName")?,
            publisher: required(YOMIKURA_UNINSTALL_KEY, "Publisher")?,
            version: required(YOMIKURA_UNINSTALL_KEY, "DisplayVersion")?,
            main_binary: required(YOMIKURA_UNINSTALL_KEY, "MainBinaryName")?,
            install_location: required(YOMIKURA_UNINSTALL_KEY, "InstallLocation")?,
            display_icon: required(YOMIKURA_UNINSTALL_KEY, "DisplayIcon")?,
            uninstall_command: required(YOMIKURA_UNINSTALL_KEY, "UninstallString")?,
            vendor_install_location: required(YOMIKURA_INSTALL_KEY, "")?,
        })
    };
    let primary = read_view(WIN64_VALUE)?;
    if (registry_key_exists(HKCU, YOMIKURA_UNINSTALL_KEY, WIN32_OPEN)?
        || registry_key_exists(HKCU, YOMIKURA_INSTALL_KEY, WIN32_OPEN)?)
        && read_view(WIN32_VALUE)? != primary
    {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "The 32-bit and 64-bit legacy registrations disagree.",
        ));
    }
    Ok(primary)
}

pub fn sha256(file: &mut File) -> io::Result<String> {
    file.rewind()?;
    let mut content = Vec::new();
    std::io::Read::by_ref(file)
        .take(MAX_PACKAGE_FILE + 1)
        .read_to_end(&mut content)?;
    if content.is_empty() || content.len() as u64 > MAX_PACKAGE_FILE {
        return Err(io::Error::other("Unexpected installer file size."));
    }
    let mut provider = null_mut();
    let algorithm = [83u16, 72, 65, 50, 53, 54, 0];
    let code = unsafe { BCryptOpenAlgorithmProvider(&mut provider, algorithm.as_ptr(), null(), 0) };
    if code < 0 {
        return Err(io::Error::other(format!(
            "Unable to open Windows SHA-256 provider ({code:#x})."
        )));
    }
    let mut digest = [0u8; 32];
    let code = unsafe {
        let result = BCryptHash(
            provider,
            null(),
            0,
            content.as_ptr(),
            content.len() as u32,
            digest.as_mut_ptr(),
            32,
        );
        BCryptCloseAlgorithmProvider(provider, 0);
        result
    };
    if code < 0 {
        return Err(io::Error::other(format!(
            "Unable to verify installer bytes ({code:#x})."
        )));
    }
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

#[repr(C)]
struct DataBlob {
    size: u32,
    data: *const u8,
}

#[link(name = "crypt32")]
extern "system" {
    fn CryptProtectData(
        input: *const DataBlob,
        description: *const u16,
        context: *const DataBlob,
        reserved: *const c_void,
        prompt: *const c_void,
        flags: u32,
        out: *mut DataBlob,
    ) -> i32;
    fn CryptUnprotectData(
        input: *const DataBlob,
        description: *mut *mut u16,
        context: *const DataBlob,
        reserved: *const c_void,
        prompt: *const c_void,
        flags: u32,
        out: *mut DataBlob,
    ) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(memory: *const c_void) -> *mut c_void;
}

fn protect(data: &[u8], context: &str, seal: bool) -> io::Result<Vec<u8>> {
    let blob = |bytes: &[u8]| DataBlob {
        size: bytes.len().try_into().unwrap_or(u32::MAX),
        data: bytes.as_ptr(),
    };
    let mut output = DataBlob {
        size: 0,
        data: null(),
    };
    let input = blob(data);
    let context = blob(context.as_bytes());
    // User-scoped DPAPI detects a changed journal or receipt independently of
    // SQLite. It is not a security boundary against code running as this user.
    let result = unsafe {
        if seal {
            CryptProtectData(&input, null(), &context, null(), null(), 1, &mut output)
        } else {
            CryptUnprotectData(&input, null_mut(), &context, null(), null(), 1, &mut output)
        }
    };
    if result == 0 {
        return Err(io::Error::other(
            "Lifecycle evidence did not pass Windows protection checks.",
        ));
    }
    if output.data.is_null() {
        return Err(io::Error::other(
            "Windows returned invalid lifecycle evidence.",
        ));
    }
    let value = unsafe { std::slice::from_raw_parts(output.data, output.size as usize) }.to_vec();
    unsafe {
        LocalFree(output.data.cast());
    }
    Ok(value)
}

pub fn seal_evidence(data: &str, context: &str) -> io::Result<String> {
    // Even when a file slot was empty, seal a versioned, nonempty value.
    let bytes = protect(format!("v1:{data}").as_bytes(), context, true)?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

pub fn open_evidence(data: &str, context: &str) -> io::Result<String> {
    let invalid = || io::Error::other("Lifecycle evidence is invalid.");
    if data.len() % 2 != 0
        || data.len() > 128 * 1024
        || !data.bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        return Err(invalid());
    }
    let bytes = (0..data.len())
        .step_by(2)
        .map(|offset| u8::from_str_radix(&data[offset..offset + 2], 16))
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|_| invalid())?;
    let value = String::from_utf8(protect(&bytes, context, false)?).map_err(|_| invalid())?;
    value
        .strip_prefix("v1:")
        .map(str::to_owned)
        .ok_or_else(invalid)
}

#[cfg(test)]
mod tests {
    #[test]
    fn receipt_proof_checks_both_contents_and_context() {
        let sealed = super::seal_evidence("expected file", "install/app").unwrap();
        assert_eq!(
            super::open_evidence(&sealed, "install/app").unwrap(),
            "expected file"
        );
        assert!(super::open_evidence(&sealed, "uninstall/app").is_err());
        let mut corrupted = sealed.into_bytes();
        let middle = corrupted.len() / 2;
        corrupted[middle] = if corrupted[middle] == b'a' {
            b'b'
        } else {
            b'a'
        };
        assert!(
            super::open_evidence(std::str::from_utf8(&corrupted).unwrap(), "install/app").is_err()
        );
    }
}

#[link(name = "rstrtmgr")]
extern "system" {
    fn RmStartSession(session: *mut u32, flags: u32, key: *mut u16) -> u32;
    fn RmRegisterResources(
        session: u32,
        nfiles: u32,
        files: *const *const u16,
        napps: u32,
        apps: *const c_void,
        nservices: u32,
        services: *const *const u16,
    ) -> u32;
    fn RmGetList(
        session: u32,
        needed: *mut u32,
        count: *mut u32,
        processes: *mut c_void,
        reasons: *mut u32,
    ) -> u32;
    fn RmEndSession(session: u32) -> u32;
}

#[repr(C)]
struct RestartManagerProcess {
    pid: u32,
    created_at: [u32; 2],
    app_name: [u16; 256],
    service_name: [u16; 64],
    app_type: u32,
    app_status: u32,
    session: u32,
    restartable: i32,
}

pub fn require_app_closed(executable: &std::path::Path) -> io::Result<()> {
    require_no_other_image_users(executable, false)
}

/// Use only while the independent helper holds the verified file. Restart
/// Manager reports that helper as a resource user even when no app is running.
pub(super) fn require_app_closed_while_pinned(executable: &std::path::Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;

    let helper = std::env::current_exe()?.canonicalize()?;
    let target = executable.canonicalize()?;
    if helper
        .as_os_str()
        .encode_wide()
        .eq(target.as_os_str().encode_wide())
    {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "The owning helper cannot exclude its own running image.",
        ));
    }
    require_no_other_image_users(executable, true)
}

fn require_no_other_image_users(executable: &std::path::Path, pinned: bool) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let path: Vec<u16> = executable
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut session = 0;
    let mut key = [0u16; 33];
    let error = unsafe { RmStartSession(&mut session, 0, key.as_mut_ptr()) };
    if error != 0 {
        return Err(io::Error::from_raw_os_error(error as i32));
    }
    let result = (|| {
        let error =
            unsafe { RmRegisterResources(session, 1, &path.as_ptr(), 0, null(), 0, null()) };
        if error != 0 {
            return Err(io::Error::from_raw_os_error(error as i32));
        }
        let mut needed = 0;
        let mut count = 0;
        let mut reasons = 0;
        if pinned {
            let mut processes: [std::mem::MaybeUninit<RestartManagerProcess>; 8] =
                std::array::from_fn(|_| std::mem::MaybeUninit::uninit());
            count = processes.len() as u32;
            let error = unsafe {
                RmGetList(
                    session,
                    &mut needed,
                    &mut count,
                    processes.as_mut_ptr().cast(),
                    &mut reasons,
                )
            };
            const DETECTED_SELF: u32 = 0x10;
            if error == 0
                && count <= processes.len() as u32
                && (reasons == 0 || (reasons == DETECTED_SELF && count == 1))
            {
                // SAFETY: on success Restart Manager initializes count rows.
                let only_holder = processes[..count as usize]
                    .iter()
                    .all(|process| unsafe { process.assume_init_ref() }.pid == std::process::id());
                if only_holder {
                    return Ok(());
                }
            } else if error != 0 && error != 234 {
                return Err(io::Error::from_raw_os_error(error as i32));
            }
            return Err(io::Error::other(
                "Another process may still be using the legacy application.",
            ));
        }
        let error =
            unsafe { RmGetList(session, &mut needed, &mut count, null_mut(), &mut reasons) };
        match error {
            0 if needed == 0 && count == 0 => Ok(()),
            0 | 234 => Err(io::Error::other(
                "Close Yomikura completely, including its tray window, and retry.",
            )),
            _ => Err(io::Error::from_raw_os_error(error as i32)),
        }
    })();
    unsafe {
        RmEndSession(session);
    }
    result
}

// The interactive registered launcher has no console. Failures before launching
// the NSIS worker still need a visible error; automation receives only its status.
pub fn uninstall_error(message: &str) {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn MessageBoxW(
            owner: *mut std::ffi::c_void,
            text: *const u16,
            title: *const u16,
            kind: u32,
        ) -> i32;
    }
    let text: Vec<u16> = message.encode_utf16().chain(std::iter::once(0)).collect();
    let title: Vec<u16> = "Yomikura Uninstall"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    // Both strings are live NUL-terminated UTF-16 buffers.
    unsafe {
        MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), 0x10);
    }
}
