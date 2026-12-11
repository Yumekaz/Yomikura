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

pub fn uninstall_string(name: &str) -> io::Result<Option<String>> {
    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Yomikura\0"
        .encode_utf16()
        .collect();
    let name: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut value = vec![0u16; 32768];
    let mut size = (value.len() * 2) as u32;
    // REG_SZ only, 64-bit Windows registration view.
    let error = unsafe {
        RegGetValueW(
            0x80000001u32 as i32 as isize,
            subkey.as_ptr(),
            name.as_ptr(),
            0x10002,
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

pub fn require_app_closed(executable: &std::path::Path) -> io::Result<()> {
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
