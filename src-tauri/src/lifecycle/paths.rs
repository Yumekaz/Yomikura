//! Confines P0 install file operations to a handle-verified Windows directory.
//! Callers still decide ownership. A path or a successful open grants no
//! authority to delete an object.

use std::ffi::c_void;
use std::fs::File;
use std::io;
use std::mem::{size_of, size_of_val};
use std::os::windows::io::{AsRawHandle, FromRawHandle};
use std::path::{Path, PathBuf};
use std::ptr;

type Handle = *mut c_void;

const READ_DATA: u32 = 0x0001;
const WRITE_DATA: u32 = 0x0002;
const ADD_SUBDIRECTORY: u32 = 0x0004;
const TRAVERSE: u32 = 0x0020;
const READ_ATTRIBUTES: u32 = 0x0080;
const DELETE: u32 = 0x0001_0000;
const SYNCHRONIZE: u32 = 0x0010_0000;
const SHARE_READ: u32 = 1;
const SHARE_WRITE: u32 = 2;
const ATTRIBUTE_DIRECTORY: u32 = 0x0010;
const ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
const OPEN_EXISTING: u32 = 3;
const BACKUP_SEMANTICS: u32 = 0x0200_0000;
const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
const NT_OPEN: u32 = 1;
const NT_CREATE: u32 = 2;
const DIRECTORY_FILE: u32 = 1;
const NON_DIRECTORY_FILE: u32 = 0x40;
const SYNCHRONOUS_IO_NONALERT: u32 = 0x20;
const OBJ_CASE_INSENSITIVE: u32 = 0x40;
const OBJ_DONT_REPARSE: u32 = 0x1000;
const FILE_RENAME_INFORMATION: i32 = 10;
const FILE_NAMES_INFORMATION: i32 = 12;
const STATUS_NO_MORE_FILES: i32 = 0x8000_0006_u32 as i32;
const FILE_DISPOSITION_INFO: i32 = 4;
const FILE_ID_INFO: i32 = 18;
const DRIVE_FIXED: u32 = 3;
const VOLUME_NAME_GUID: u32 = 1;

#[repr(C)]
struct UnicodeString {
    length: u16,
    capacity: u16,
    buffer: *const u16,
}

#[repr(C)]
struct ObjectAttributes {
    length: u32,
    root_directory: Handle,
    name: *mut UnicodeString,
    attributes: u32,
    security_descriptor: *mut c_void,
    security_quality_of_service: *mut c_void,
}

#[repr(C)]
struct IoStatusBlock {
    status_or_pointer: usize,
    information: usize,
}

#[repr(C)]
struct ByHandleFileInformation {
    attributes: u32,
    creation_time: [u32; 2],
    access_time: [u32; 2],
    write_time: [u32; 2],
    serial: u32,
    size_high: u32,
    size_low: u32,
    link_count: u32,
    index_high: u32,
    index_low: u32,
}

#[repr(C)]
struct FileIdentity {
    serial: u64,
    file_id: [u8; 16],
}

#[repr(C)]
struct NameInformation {
    next_entry_offset: u32,
    file_index: u32,
    name_bytes: u32,
    name: [u16; 256],
}

#[repr(C)]
struct RenameInfo {
    flags: u32,
    root: Handle,
    name_bytes: u32,
    name: [u16; 1],
}

#[link(name = "kernel32")]
extern "system" {
    fn CreateFileW(
        name: *const u16,
        access: u32,
        share: u32,
        security: *mut c_void,
        creation: u32,
        flags: u32,
        template: Handle,
    ) -> Handle;
    fn GetFileInformationByHandle(handle: Handle, info: *mut c_void) -> i32;
    fn GetFileInformationByHandleEx(
        handle: Handle,
        class: i32,
        info: *mut c_void,
        size: u32,
    ) -> i32;
    fn SetFileInformationByHandle(
        handle: Handle,
        class: i32,
        info: *const c_void,
        size: u32,
    ) -> i32;
    fn GetFinalPathNameByHandleW(handle: Handle, path: *mut u16, size: u32, flags: u32) -> u32;
    fn GetDriveTypeW(path: *const u16) -> u32;
    fn GetDiskFreeSpaceExW(
        path: *const u16,
        available: *mut u64,
        total: *mut u64,
        free: *mut u64,
    ) -> i32;
}

#[link(name = "ntdll")]
extern "system" {
    fn NtCreateFile(
        handle: *mut Handle,
        access: u32,
        attributes: *mut ObjectAttributes,
        status: *mut IoStatusBlock,
        allocation: *const i64,
        file_attributes: u32,
        share: u32,
        disposition: u32,
        options: u32,
        ea_buffer: *const c_void,
        ea_length: u32,
    ) -> i32;
    fn NtQueryDirectoryFile(
        handle: Handle,
        event: Handle,
        apc_routine: *mut c_void,
        apc_context: *mut c_void,
        status: *mut IoStatusBlock,
        info: *mut c_void,
        length: u32,
        class: i32,
        single_entry: u8,
        name: *const UnicodeString,
        restart: u8,
    ) -> i32;
    fn NtSetInformationFile(
        handle: Handle,
        status: *mut IoStatusBlock,
        info: *const c_void,
        length: u32,
        class: i32,
    ) -> i32;
    fn RtlNtStatusToDosError(status: i32) -> u32;
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

fn rejected(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, message)
}

/// Validate a single ordinary name before using it in any Windows API.
pub fn validate_filename(name: &str) -> io::Result<()> {
    let reserved_stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end_matches(' ')
        .to_ascii_uppercase();
    let numbered_device = reserved_stem
        .strip_prefix("COM")
        .or_else(|| reserved_stem.strip_prefix("LPT"))
        .is_some_and(|suffix| {
            matches!(
                suffix,
                "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        });
    if name.is_empty()
        || name.ends_with(['.', ' '])
        || name.encode_utf16().count() > 255
        || name
            .chars()
            .any(|ch| ch.is_control() || "<>:\"/\\|?*".contains(ch))
        || matches!(
            reserved_stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        || numbered_device
    {
        return Err(invalid("Choose an ordinary Windows file or folder name."));
    }
    Ok(())
}

fn split_path(path: &Path) -> io::Result<(String, Vec<String>)> {
    // Inspect before Path::components could normalize separators or dot segments.
    let rendered = path
        .to_str()
        .ok_or_else(|| invalid("The Windows path contains invalid text."))?
        .replace('/', "\\");
    let bytes = rendered.as_bytes();
    if bytes.len() < 4
        || !bytes[0].is_ascii_alphabetic()
        || &bytes[1..3] != b":\\"
        || rendered.encode_utf16().count() >= 32_767
    {
        return Err(invalid("Choose a folder below a local drive root."));
    }
    let drive = format!("{}:\\", char::from(bytes[0].to_ascii_uppercase()));
    let components = rendered[3..].trim_end_matches('\\');
    if components.is_empty() {
        return Err(invalid(
            "A drive root cannot be an installation destination.",
        ));
    }
    let components: Vec<_> = components.split('\\').map(str::to_owned).collect();
    for component in &components {
        validate_filename(component)?;
    }
    Ok((drive, components))
}

fn terminated(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

fn win_handle(handle: Handle) -> io::Result<File> {
    if handle.is_null() || handle == -1_isize as Handle {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: an owning Windows disk handle is returned by the call site.
    Ok(unsafe { File::from_raw_handle(handle) })
}

fn verify(file: &File, directory: bool) -> io::Result<()> {
    let mut info = std::mem::MaybeUninit::<ByHandleFileInformation>::uninit();
    // SAFETY: the handle is live and info is writable for the documented structure.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr().cast()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: a successful Win32 call initialized the structure.
    let info = unsafe { info.assume_init() };
    if info.attributes & ATTRIBUTE_REPARSE_POINT != 0
        || (info.attributes & ATTRIBUTE_DIRECTORY != 0) != directory
        || (!directory && info.link_count != 1)
    {
        return Err(rejected(
            "The resource is redirected, hard-linked, or has an unexpected type.",
        ));
    }
    Ok(())
}

fn relative_open(
    parent: &File,
    component: &str,
    directory: bool,
    access: u32,
    share: u32,
    disposition: u32,
) -> io::Result<File> {
    validate_filename(component)?;
    let name: Vec<u16> = component.encode_utf16().collect();
    let bytes = (name.len() * size_of::<u16>()) as u16;
    let mut name = UnicodeString {
        length: bytes,
        capacity: bytes,
        buffer: name.as_ptr(),
    };
    let mut attributes = ObjectAttributes {
        length: size_of::<ObjectAttributes>() as u32,
        root_directory: parent.as_raw_handle(),
        name: &mut name,
        attributes: OBJ_CASE_INSENSITIVE | OBJ_DONT_REPARSE,
        security_descriptor: ptr::null_mut(),
        security_quality_of_service: ptr::null_mut(),
    };
    let mut status = IoStatusBlock {
        status_or_pointer: 0,
        information: 0,
    };
    let mut handle = ptr::null_mut();
    let kind = if directory {
        DIRECTORY_FILE
    } else {
        NON_DIRECTORY_FILE
    };
    // SAFETY: all structures use the native ABI and live through this synchronous call.
    let result = unsafe {
        NtCreateFile(
            &mut handle,
            access | READ_ATTRIBUTES | SYNCHRONIZE,
            &mut attributes,
            &mut status,
            ptr::null(),
            0,
            share,
            disposition,
            kind | SYNCHRONOUS_IO_NONALERT | OPEN_REPARSE_POINT,
            ptr::null(),
            0,
        )
    };
    if result < 0 {
        // SAFETY: this translates an NTSTATUS returned above into a Win32 error.
        return Err(io::Error::from_raw_os_error(
            unsafe { RtlNtStatusToDosError(result) } as i32,
        ));
    }
    let file = win_handle(handle)?;
    verify(&file, directory)?;
    Ok(file)
}

fn open_volume_path(path: &str, access: u32) -> io::Result<File> {
    let wide = terminated(path);
    // SAFETY: the nul-terminated path and all pointer arguments live through the call.
    let root = win_handle(unsafe {
        CreateFileW(
            wide.as_ptr(),
            access,
            SHARE_READ | SHARE_WRITE,
            ptr::null_mut(),
            OPEN_EXISTING,
            BACKUP_SEMANTICS | OPEN_REPARSE_POINT,
            ptr::null_mut(),
        )
    })?;
    verify(&root, true)?;
    Ok(root)
}

fn open_drive(drive: &str) -> io::Result<(File, String)> {
    let root = open_volume_path(drive, READ_ATTRIBUTES | TRAVERSE)?;
    // Reject aliases to a subtree (including SUBST) and non-local volumes.
    let mut name = [0_u16; 128];
    // SAFETY: the root handle is live and the output buffer is writable.
    let length = unsafe {
        GetFinalPathNameByHandleW(
            root.as_raw_handle(),
            name.as_mut_ptr(),
            name.len() as u32,
            VOLUME_NAME_GUID,
        )
    } as usize;
    if length == 0 || length >= name.len() {
        return Err(rejected(
            "The physical installation volume could not be verified.",
        ));
    }
    let volume = String::from_utf16(&name[..length])
        .map_err(|_| rejected("The volume has an invalid identity."))?;
    if !volume.starts_with(r"\\?\Volume{")
        || !volume.ends_with("}\\")
        || volume.len() != 49
        || unsafe { GetDriveTypeW(name.as_ptr()) } != DRIVE_FIXED
    {
        return Err(rejected("Choose a folder on a local fixed volume."));
    }
    Ok((root, volume))
}

#[derive(Clone, Copy)]
enum Missing {
    Fail,
    Create,
    Nearest,
}

/// Check an existing or proposed target without creating anything.
pub fn validate_destination(path: &Path) -> io::Result<u64> {
    Directory::preflight(path)
}

/// Identity for an already pinned, ordinary file on a verified volume.
pub fn file_identity(file: &File) -> io::Result<String> {
    verify(file, false)?;
    object_identity(file)
}

fn object_identity(file: &File) -> io::Result<String> {
    let mut value = std::mem::MaybeUninit::<FileIdentity>::uninit();
    // SAFETY: the live handle is borrowed and the buffer matches FILE_ID_INFO.
    if unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FILE_ID_INFO,
            value.as_mut_ptr().cast(),
            size_of::<FileIdentity>() as u32,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: a successful Win32 call initialized the structure.
    let value = unsafe { value.assume_init() };
    let mut id = String::with_capacity(32);
    for byte in value.file_id {
        use std::fmt::Write;
        write!(&mut id, "{byte:02x}").expect("writing to a string cannot fail");
    }
    Ok(format!("{:016x}:{id}", value.serial))
}

/// Pinned chain to a local directory. Direct file methods accept one component.
pub struct Directory {
    chain: Vec<File>,
    path: PathBuf,
    volume: String,
}

impl Directory {
    pub fn open(path: &Path) -> io::Result<Self> {
        Self::walk(path, Missing::Fail)
    }

    pub fn open_or_create(path: &Path) -> io::Result<Self> {
        Self::walk(path, Missing::Create)
    }

    pub fn open_child(&self, name: &str) -> io::Result<Self> {
        self.child(name, NT_OPEN)
    }

    /// Create a child relative to the retained parent. A name collision never
    /// grants ownership of the existing directory.
    pub fn create_child(&self, name: &str) -> io::Result<Self> {
        self.child(name, NT_CREATE)
    }

    fn child(&self, name: &str, disposition: u32) -> io::Result<Self> {
        let mut chain = self
            .chain
            .iter()
            .map(File::try_clone)
            .collect::<io::Result<Vec<_>>>()?;
        let child = relative_open(
            self.handle(),
            name,
            true,
            TRAVERSE,
            SHARE_READ | SHARE_WRITE,
            disposition,
        )?;
        chain.push(child);
        Ok(Self {
            chain,
            path: self.path.join(name),
            volume: self.volume.clone(),
        })
    }

    /// Check create rights and available bytes without creating the destination.
    pub fn preflight(path: &Path) -> io::Result<u64> {
        let nearest = Self::walk(path, Missing::Nearest)?;
        let _access = nearest.reopen(WRITE_DATA | ADD_SUBDIRECTORY)?;
        nearest.free_bytes()
    }

    fn reopen(&self, rights: u32) -> io::Result<File> {
        // Reopen the pinned object. The physical volume GUID is already pinned
        // when there is no parent handle for a volume's root.
        let access = match self.chain.iter().rev().nth(1) {
            Some(parent) => {
                let name = self
                    .path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .ok_or_else(|| invalid("The destination directory has no ordinary name."))?;
                relative_open(
                    parent,
                    name,
                    true,
                    rights,
                    SHARE_READ | SHARE_WRITE,
                    NT_OPEN,
                )?
            }
            None => open_volume_path(&self.volume, READ_ATTRIBUTES | rights)?,
        };
        if object_identity(&access)? != object_identity(self.handle())? {
            return Err(rejected(
                "The installation directory changed during validation.",
            ));
        }
        Ok(access)
    }

    /// Observe the contents of the retained directory object. A later create
    /// must still be exclusive because another process can add a directory entry.
    pub fn is_empty(&self) -> io::Result<bool> {
        self.has_only_entry(None)
    }

    /// Accept exactly the manifested entry. Stop at the first unexpected name.
    pub fn contains_only(&self, name: &str) -> io::Result<bool> {
        validate_filename(name)?;
        let expected: Vec<u16> = name.encode_utf16().collect();
        self.has_only_entry(Some(&expected))
    }

    fn has_only_entry(&self, mut expected: Option<&[u16]>) -> io::Result<bool> {
        let directory = self.reopen(READ_DATA)?;
        loop {
            let mut status = IoStatusBlock {
                status_or_pointer: 0,
                information: 0,
            };
            let mut entry = NameInformation {
                next_entry_offset: 0,
                file_index: 0,
                name_bytes: 0,
                name: [0; 256],
            };
            // SAFETY: the file was opened for synchronous directory I/O. Both
            // output pointers are properly aligned and live through the query.
            let result = unsafe {
                NtQueryDirectoryFile(
                    directory.as_raw_handle(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    &mut status,
                    ptr::addr_of_mut!(entry).cast(),
                    size_of::<NameInformation>() as u32,
                    FILE_NAMES_INFORMATION,
                    1,
                    ptr::null(),
                    0,
                )
            };
            if result == STATUS_NO_MORE_FILES {
                return Ok(expected.is_none());
            }
            if result != 0 {
                return Err(io::Error::from_raw_os_error(
                    unsafe { RtlNtStatusToDosError(result) } as i32,
                ));
            }
            let bytes = entry.name_bytes as usize;
            if bytes == 0
                || bytes % size_of::<u16>() != 0
                || bytes > size_of_val(&entry.name)
                || status.information < std::mem::offset_of!(NameInformation, name) + bytes
            {
                return Err(rejected("Windows returned an incomplete directory entry."));
            }
            const DOT: u16 = b'.' as u16;
            let name = &entry.name[..bytes / size_of::<u16>()];
            if matches!(name, [DOT] | [DOT, DOT]) {
                continue;
            }
            if expected.take() != Some(name) {
                return Ok(false);
            }
        }
    }

    fn walk(path: &Path, missing: Missing) -> io::Result<Self> {
        let (drive, components) = split_path(path)?;
        let (root, volume) = open_drive(&drive)?;
        let mut directory = Self {
            chain: vec![root],
            path: PathBuf::from(drive),
            volume,
        };
        for component in components {
            let open_child = |disposition| {
                relative_open(
                    directory.handle(),
                    &component,
                    true,
                    TRAVERSE,
                    SHARE_READ | SHARE_WRITE,
                    disposition,
                )
            };
            let child = match open_child(NT_OPEN) {
                Ok(child) => child,
                Err(error) if error.kind() == io::ErrorKind::NotFound => match missing {
                    Missing::Fail => return Err(error),
                    Missing::Nearest => break,
                    Missing::Create => match open_child(NT_CREATE) {
                        Ok(child) => child,
                        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                            open_child(NT_OPEN)?
                        }
                        Err(error) => return Err(error),
                    },
                },
                Err(error) => return Err(error),
            };
            directory.chain.push(child);
            directory.path.push(component);
        }
        Ok(directory)
    }

    fn handle(&self) -> &File {
        self.chain
            .last()
            .expect("the verified volume root is retained")
    }

    /// For display and identity comparisons. Mutations go through the handle.
    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn free_bytes(&self) -> io::Result<u64> {
        let mut volume_path = self.volume.clone();
        // Query the verified directory instead of the volume root, whose ACL
        // can deny the caller's free-space probe on corporate Windows images.
        let rendered = self.path.to_str().expect("validated text path");
        volume_path.push_str(&rendered[3..]);
        let location = terminated(&volume_path);
        let mut available = 0;
        // SAFETY: location is nul-terminated and available is a writable u64.
        if unsafe {
            GetDiskFreeSpaceExW(
                location.as_ptr(),
                &mut available,
                ptr::null_mut(),
                ptr::null_mut(),
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(available)
    }

    pub fn identity(&self) -> io::Result<String> {
        self.ancestor_identity(0)
    }

    pub(super) fn volume_path(&self) -> io::Result<PathBuf> {
        use std::os::windows::ffi::OsStringExt;

        let mut path = vec![0u16; 32_768];
        // SAFETY: the directory handle is retained and the buffer writable.
        let len = unsafe {
            GetFinalPathNameByHandleW(
                self.handle().as_raw_handle(),
                path.as_mut_ptr(),
                path.len() as u32,
                VOLUME_NAME_GUID,
            )
        } as usize;
        if len == 0
            || len >= path.len()
            || !path[..len].starts_with(&self.volume.encode_utf16().collect::<Vec<_>>())
        {
            return Err(rejected(
                "The pinned directory's volume-qualified path could not be verified.",
            ));
        }
        Ok(PathBuf::from(std::ffi::OsString::from_wide(&path[..len])))
    }

    pub(super) fn ancestor_identity(&self, levels: usize) -> io::Result<String> {
        let ancestor = self
            .chain
            .iter()
            .rev()
            .nth(levels)
            .ok_or_else(|| invalid("The installation directory has no such ancestor."))?;
        Ok(format!("{}:{}", self.volume, object_identity(ancestor)?))
    }

    pub fn open_file(&self, name: &str) -> io::Result<File> {
        relative_open(self.handle(), name, false, READ_DATA, SHARE_READ, NT_OPEN)
    }

    pub(super) fn lock_file(&self, name: &str, create: bool) -> io::Result<File> {
        relative_open(
            self.handle(),
            name,
            false,
            READ_DATA | WRITE_DATA,
            0,
            if create { NT_CREATE } else { NT_OPEN },
        )
    }

    /// Hold the exact flat file against new image opens. The bridge plans
    /// replacement separately and must also check live image users.
    pub(super) fn exclude_image_open(&self, name: &str) -> io::Result<File> {
        relative_open(self.handle(), name, false, READ_DATA | DELETE, 0, NT_OPEN)
    }

    pub fn create_file(&self, name: &str) -> io::Result<File> {
        relative_open(
            self.handle(),
            name,
            false,
            READ_DATA | WRITE_DATA,
            SHARE_READ,
            NT_CREATE,
        )
    }

    /// Opens an ordinary file for flushing or verified rewriting, without
    /// modifying it. The caller must check ownership before any write.
    pub(super) fn open_file_for_write(&self, name: &str) -> io::Result<File> {
        relative_open(
            self.handle(),
            name,
            false,
            READ_DATA | WRITE_DATA,
            SHARE_READ,
            NT_OPEN,
        )
    }

    /// Rewrites an already recorded staging object without ever truncating an
    /// unrelated file placed at the staging name after an interruption.
    pub fn rewrite_file_if(
        &self,
        name: &str,
        matches: impl FnOnce(&File) -> io::Result<bool>,
    ) -> io::Result<File> {
        let file = self.open_file_for_write(name)?;
        if !matches(&file)? {
            return Err(rejected(
                "The staging file no longer matches the installation plan.",
            ));
        }
        verify(&file, false)?;
        file.set_len(0)?;
        Ok(file)
    }

    /// Pins an ordinary file for exact-byte and identity checks while preventing
    /// writes, replacement and hard-link changes through existing handles.
    pub fn open_file_for_mutation(&self, name: &str) -> io::Result<File> {
        relative_open(
            self.handle(),
            name,
            false,
            READ_DATA | DELETE,
            SHARE_READ,
            NT_OPEN,
        )
    }

    fn verified_file_for_change(
        &self,
        name: &str,
        matches: impl FnOnce(&mut File) -> io::Result<bool>,
    ) -> io::Result<Option<File>> {
        let mut file = match self.open_file_for_mutation(name) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        if !matches(&mut file)? {
            return Err(rejected(
                "The resource no longer matches the installation plan.",
            ));
        }
        verify(&file, false)?;
        Ok(Some(file))
    }

    pub fn rename_file_if(
        &self,
        source: &str,
        destination: &str,
        matches: impl FnOnce(&mut File) -> io::Result<bool>,
    ) -> io::Result<bool> {
        validate_filename(destination)?;
        let Some(file) = self.verified_file_for_change(source, matches)? else {
            return Ok(false);
        };
        Self::rename_verified_open_file(&file, destination)?;
        Ok(true)
    }

    /// The caller must hold the verified source handle with DELETE access.
    /// Relative no-replace rename never switches to a path-reopened source.
    pub(super) fn rename_verified_open_file(file: &File, destination: &str) -> io::Result<()> {
        validate_filename(destination)?;
        verify(file, false)?;
        let name: Vec<u16> = destination.encode_utf16().collect();
        let size = size_of::<RenameInfo>() + name.len() * size_of::<u16>();
        let mut buffer = vec![0_usize; size.div_ceil(size_of::<usize>())];
        let info = buffer.as_mut_ptr().cast::<RenameInfo>();
        let mut status = IoStatusBlock {
            status_or_pointer: 0,
            information: 0,
        };
        // SAFETY: this pointer is aligned and the variable-length name buffer fits.
        // A simple name with a null root renames within the current directory.
        // Flags are zero, so a destination collision leaves both files intact.
        let result = unsafe {
            (*info).name_bytes = (name.len() * size_of::<u16>()) as u32;
            ptr::copy_nonoverlapping(
                name.as_ptr(),
                ptr::addr_of_mut!((*info).name).cast(),
                name.len(),
            );
            NtSetInformationFile(
                file.as_raw_handle(),
                &mut status,
                info.cast(),
                size as u32,
                FILE_RENAME_INFORMATION,
            )
        };
        if result < 0 {
            return Err(io::Error::from_raw_os_error(
                unsafe { RtlNtStatusToDosError(result) } as i32,
            ));
        }
        Ok(())
    }

    pub fn remove_file_if(
        &self,
        name: &str,
        matches: impl FnOnce(&mut File) -> io::Result<bool>,
    ) -> io::Result<bool> {
        let Some(file) = self.verified_file_for_change(name, matches)? else {
            return Ok(false);
        };
        let delete: u8 = 1; // FILE_DISPOSITION_INFO contains a BOOLEAN.
                            // SAFETY: delete is the one-byte Win32 structure and file grants DELETE.
        if unsafe {
            SetFileInformationByHandle(
                file.as_raw_handle(),
                FILE_DISPOSITION_INFO,
                ptr::addr_of!(delete).cast(),
                size_of::<u8>() as u32,
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        drop(file);
        match self.open_file(name) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(true),
            Err(error) => Err(error),
            Ok(_) => Err(rejected("The removed file's name is still in use.")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::atomic::{AtomicU32, Ordering};

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let root = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join(format!(
                    "yomikura-path-test-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
            std::fs::create_dir(&root).unwrap();
            Self(root)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for name in ["ordinary", "link", "candidate", "target", "backup"] {
                let _ = std::fs::remove_file(self.0.join(name));
            }
            let _ = std::fs::remove_dir(self.0.join("junction"));
            let _ = std::fs::remove_dir(self.0.join("real"));
            let _ = std::fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn rejects_unsafe_windows_names_without_normalizing_them() {
        for name in [
            "",
            ".",
            "..",
            "nested/file",
            "nested\\file",
            "file:stream",
            "NUL.txt",
            "COM¹",
            "LPT2.ini",
            "CON .txt",
            "a.",
            "a ",
            "a\0b",
        ] {
            assert!(validate_filename(name).is_err(), "{name:?}");
        }
        for path in [
            r"C:\",
            r"C:\.\data",
            r"C:\..\data",
            r"C:\one\\data",
            r"C:data",
            r"\\server\share\data",
            r"\\?\C:\data",
        ] {
            assert!(split_path(Path::new(path)).is_err(), "{path:?}");
        }
        assert!(split_path(Path::new(r"E:\Comic Library\読み物")).is_ok());
    }

    #[test]
    fn no_replace_and_delete_requires_verified_content() -> io::Result<()> {
        let fixture = Fixture::new();
        let dir = Directory::open(&fixture.0)?;
        dir.create_file("candidate")?.write_all(b"candidate")?;
        dir.create_file("target")?.write_all(b"unrelated")?;
        assert!(dir
            .rename_file_if("candidate", "target", |_| Ok(true))
            .is_err());
        assert!(dir.remove_file_if("target", |_| Ok(false)).is_err());
        assert_eq!(std::fs::read(fixture.0.join("target"))?, b"unrelated");
        assert!(dir.rename_file_if("candidate", "backup", |file| {
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes)?;
            Ok(bytes == b"candidate")
        })?);
        assert!(dir.remove_file_if("backup", |_| Ok(true))?);
        assert!(!dir.remove_file_if("backup", |_| Ok(true))?);
        Ok(())
    }

    #[test]
    fn refuses_hardlinks_and_holds_the_directory_in_place() -> io::Result<()> {
        let fixture = Fixture::new();
        let dir = Directory::open(&fixture.0)?;
        dir.create_file("ordinary")?.write_all(b"retain")?;
        std::fs::hard_link(fixture.0.join("ordinary"), fixture.0.join("link"))?;
        assert!(dir.open_file("ordinary").is_err());
        assert!(dir.remove_file_if("link", |_| Ok(true)).is_err());
        assert_eq!(std::fs::read(fixture.0.join("link"))?, b"retain");
        assert!(std::fs::remove_dir(&fixture.0).is_err());
        Ok(())
    }

    #[test]
    fn creation_requires_exclusive_name_and_missing_reads_are_reported() -> io::Result<()> {
        let fixture = Fixture::new();
        let dir = Directory::open(&fixture.0)?;
        assert_eq!(
            dir.open_file("ordinary").unwrap_err().kind(),
            io::ErrorKind::NotFound
        );
        dir.create_file("ordinary")?;
        assert_eq!(
            dir.create_file("ordinary").unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(
            dir.identity().expect("resolve directory identity"),
            Directory::open(&fixture.0)?.identity()?
        );
        assert!(dir.free_bytes().expect("query free space") > 0);
        assert!(
            Directory::preflight(&fixture.0.join("new-root")).expect("directory preflight") > 0
        );
        assert!(!fixture.0.join("new-root").exists());
        Ok(())
    }

    #[test]
    fn lists_only_the_pinned_directory() -> io::Result<()> {
        let fixture = Fixture::new();
        let dir = Directory::open(&fixture.0)?;
        assert!(dir.is_empty()?);
        dir.create_file("ordinary")?;
        assert!(!dir.is_empty()?);
        Ok(())
    }

    #[test]
    fn resumes_only_the_recorded_staging_file() -> io::Result<()> {
        let fixture = Fixture::new();
        let dir = Directory::open(&fixture.0)?;
        let mut previous = dir.create_file("candidate")?;
        previous.write_all(b"partial")?;
        let identity = file_identity(&previous)?;
        drop(previous);
        assert!(dir.rewrite_file_if("candidate", |_| Ok(false)).is_err());
        assert_eq!(std::fs::read(fixture.0.join("candidate"))?, b"partial");
        dir.rewrite_file_if("candidate", |file| Ok(file_identity(file)? == identity))?
            .write_all(b"complete")?;
        assert_eq!(std::fs::read(fixture.0.join("candidate"))?, b"complete");
        Ok(())
    }

    #[test]
    fn fails_closed_while_existing_file_is_locked() -> io::Result<()> {
        use std::os::windows::fs::OpenOptionsExt;

        let fixture = Fixture::new();
        let dir = Directory::open(&fixture.0)?;
        let target = fixture.0.join("target");
        dir.create_file("target")?
            .write_all(b"retained while locked")?;
        let lock = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&target)?;
        assert!(dir.open_file_for_mutation("target").is_err());
        assert!(dir
            .rename_file_if("target", "backup", |_| panic!("checked a locked file"))
            .is_err());
        assert!(dir
            .remove_file_if("target", |_| panic!("checked a locked file"))
            .is_err());
        drop(lock);
        assert_eq!(std::fs::read(target)?, b"retained while locked");
        assert!(!fixture.0.join("backup").exists());
        Ok(())
    }

    #[test]
    fn rejects_junctions_even_when_requested_leaf_does_not_exist() -> io::Result<()> {
        let fixture = Fixture::new();
        let target = fixture.0.join("real");
        let link = fixture.0.join("junction");
        std::fs::create_dir(&target)?;
        let system = std::env::var_os("SystemRoot").expect("Windows system directory");
        let shell = PathBuf::from(system).join("System32/WindowsPowerShell/v1.0/powershell.exe");
        let command = std::process::Command::new(shell)
            .args(["-NoProfile", "-NonInteractive", "-Command", "New-Item -ErrorAction Stop -ItemType Junction -Path $env:YOMIKURA_TEST_LINK -Target $env:YOMIKURA_TEST_TARGET | Out-Null"])
            .env("YOMIKURA_TEST_LINK", &link)
            .env("YOMIKURA_TEST_TARGET", &target)
            .output()?;
        assert!(
            command.status.success(),
            "{}",
            String::from_utf8_lossy(&command.stderr)
        );
        assert!(Directory::open(&link).is_err());
        assert!(validate_destination(&link.join("new-root")).is_err());
        assert!(Directory::open_or_create(&link.join("new-root")).is_err());
        assert!(std::fs::read_dir(&target)?.next().is_none());
        Ok(())
    }
}
