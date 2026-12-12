//! Effective package rights, shared by the standalone helper and opt-in
//! readiness child. Test a synthetic descriptor entirely in memory.
//! See the differential controls in probe_lpac_fixture.rs.
use std::ffi::c_void;
use std::io;
use std::mem::size_of_val;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
use std::ptr::{null, null_mut};

#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(address: *const c_void) -> *mut c_void;
}

fn win32(status: i32) -> io::Result<()> {
    if status == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

pub(super) const TOKEN_DUPLICATE: u32 = 2;
const TOKEN_QUERY: u32 = 8;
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

pub(super) fn require_restricted(token: RawHandle, class_46: io::Result<u32>) -> io::Result<()> {
    // Some Windows builds reject class 46 from user mode. Never accept
    // a contrary answer, a different query error or a failed access check.
    match class_46 {
        Ok(1) => (),
        Err(error) if error.raw_os_error() == Some(87) => (),
        Err(error) => return Err(error),
        Ok(_) => return Err(io::ErrorKind::PermissionDenied.into()),
    }
    if effective_rights(token)? != (true, 2) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(())
}

pub(super) fn effective_rights(primary: RawHandle) -> io::Result<(bool, u32)> {
    let mut identity = null_mut();
    // SecurityIdentification permits identity checks on this handle only.
    win32(unsafe { DuplicateTokenEx(primary, TOKEN_QUERY, null(), 1, 2, &mut identity) })?;
    let identity = unsafe { OwnedHandle::from_raw_handle(identity) };
    // Effective package ACL comparison. World supplies the ordinary part
    // of the access check. The package groups contribute different bits.
    let descriptor_text = "O:SYG:SYD:(A;;0x3;;;WD)(A;;0x1;;;AC)(A;;0x2;;;S-1-15-2-2)"
        .encode_utf16()
        .chain([0])
        .collect::<Vec<_>>();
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

// Only enabled for the separate VM experiment. Ordinary builds admit no
// capabilities. The launcher and both process token checks share the policy.
#[cfg(yomi_probe_com)]
#[repr(C)]
pub(super) struct Capability {
    sid: *mut c_void,
    attributes: u32,
}

#[cfg(yomi_probe_com)]
#[link(name = "onecoreuap")]
extern "system" {
    fn DeriveCapabilitySidsFromName(
        name: *const u16,
        groups: *mut *mut *mut c_void,
        group_count: *mut u32,
        capabilities: *mut *mut *mut c_void,
        capability_count: *mut u32,
    ) -> i32;
}

#[cfg(yomi_probe_com)]
impl Capability {
    pub(super) fn com_only() -> io::Result<Self> {
        let name = "lpacCom".encode_utf16().chain([0]).collect::<Vec<_>>();
        let mut groups = null_mut();
        let mut capabilities = null_mut();
        let mut group_count = 0;
        let mut count = 0;
        win32(unsafe {
            DeriveCapabilitySidsFromName(
                name.as_ptr(),
                &mut groups,
                &mut group_count,
                &mut capabilities,
                &mut count,
            )
        })?;
        // Windows allocates both arrays and each SID separately. Retain
        // just the application capability until process creation completes.
        unsafe {
            let mut sid = null_mut();
            for index in 0..group_count as usize {
                LocalFree(*groups.add(index));
            }
            LocalFree(groups.cast());
            for index in 0..count as usize {
                if count == 1 {
                    sid = *capabilities;
                } else {
                    LocalFree(*capabilities.add(index));
                }
            }
            LocalFree(capabilities.cast());
            if sid.is_null() {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
            Ok(Self { sid, attributes: 4 }) // SE_GROUP_ENABLED
        }
    }
}

#[cfg(yomi_probe_com)]
impl Drop for Capability {
    fn drop(&mut self) {
        unsafe { LocalFree(self.sid) };
    }
}

pub(super) fn require_capabilities(groups: &[usize; 16]) -> io::Result<()> {
    #[cfg(yomi_probe_com)]
    let expected = {
        #[link(name = "advapi32")]
        extern "system" {
            fn EqualSid(a: *const c_void, b: *const c_void) -> i32;
        }
        let com = Capability::com_only()?;
        // x64 TOKEN_GROUPS contains an aligned SID_AND_ATTRIBUTES. The
        // kernel's pointer refers into this still-live query buffer.
        groups[0] as u32 == 1
            && groups[1] != 0
            && groups[2] as u32 & 4 != 0
            && unsafe { EqualSid(groups[1] as *const c_void, com.sid) } != 0
    };
    #[cfg(not(yomi_probe_com))]
    let expected = groups[0] as u32 == 0;
    if !expected {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(())
}
