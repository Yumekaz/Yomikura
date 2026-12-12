//! First-bridge recovery material. The coordinator owns maintenance admission,
//! package trust and the decision to resume or stop in repair.

use super::{
    blocked, broker,
    catalog::{Catalog, Operation, OperationKind},
    file_identity,
    generation_journal::{read, save},
    path_prefix, required, windows, Directory, Result,
};
use std::ffi::{c_void, OsStr, OsString};
use std::fs::File;
use std::io::{self, Cursor, Read, Seek};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};

pub const PAYLOAD: &str = "yomikura-recovery.exe";
pub const VERB: &str = "recover-bridge";
const SHORTCUT: &str = "Yomikura Recovery.lnk";
const PLAN: &str = "bridge-recovery-plan";
const LINK_BYTES: &str = "bridge-recovery-link-bytes";
pub(super) const VERIFIED: &str = "verified-bridge-recovery";

pub struct WorkerSource<'a> {
    pub directory: &'a Directory,
    pub sha256: &'a str,
    pub size: u64,
}

/// Keep both handles and their verified directory chains pinned through the
/// first change to the installed flat controls.
pub struct ReadyRecovery<'a> {
    operation: Operation,
    state: &'a Directory,
    root: &'a Directory,
    _programs: Directory,
    worker: File,
    _link: File,
}

impl ReadyRecovery<'_> {
    pub(super) fn worker_pins(&self) -> (&Directory, &Directory, &File, i64) {
        (self.state, self.root, &self.worker, self.operation.id)
    }

    pub(super) fn belongs_to(&self, operation: &Operation, root: &Directory) -> Result<bool> {
        Ok(&self.operation == operation && self.root.identity()? == root.identity()?)
    }

    /// Verifies the pathname of the invocation against the pinned disk
    /// object. This cannot authenticate the process's mapped image. A
    /// coordinator needs separate process admission before using it to act.
    pub fn check_invoked_path(&self) -> Result<()> {
        let actual = std::env::current_exe()?;
        if !actual
            .as_os_str()
            .eq_ignore_ascii_case(self.state.path().join(PAYLOAD).as_os_str())
            || file_identity(&self.state.open_file(PAYLOAD)?)? != file_identity(&self.worker)?
        {
            return Err(blocked("Run the verified Yomikura Recovery shortcut."));
        }
        Ok(())
    }
}

/// The install/update coordinator calls this while holding the P0 catalog
/// lease. A published worker and shortcut can be replayed without Setup.
pub fn publish<'a>(
    db: &Catalog,
    operation: &Operation,
    state: &'a Directory,
    root: &'a Directory,
    source: Option<WorkerSource<'_>>,
) -> Result<ReadyRecovery<'a>> {
    publish_at(db, operation, state, root, programs(state)?, source)
}

/// Read-only verification after the installed worker opens an existing catalog.
/// The coordinator chooses the operation from that catalog, never from argv.
pub fn open_installed<'a>(
    db: &Catalog,
    operation: &Operation,
    state: &'a Directory,
    root: &'a Directory,
) -> Result<ReadyRecovery<'a>> {
    open_at(db, operation, state, root, programs(state)?)
}

fn programs(state: &Directory) -> Result<Directory> {
    if !state
        .path()
        .as_os_str()
        .eq_ignore_ascii_case(broker::directory()?.as_os_str())
    {
        return Err(blocked("The Yomikura recovery directory is invalid."));
    }
    Ok(Directory::open(&known_programs()?)?)
}

fn directories(
    db: &Catalog,
    operation: &Operation,
    state: &Directory,
    root: &Directory,
    programs: &Directory,
) -> Result<String> {
    let root_id = root.identity()?;
    let root_path = root.volume_path()?;
    let state_path = state.volume_path()?;
    let programs_path = programs.volume_path()?;
    let apart = |left, right| !path_prefix(left, right) && !path_prefix(right, left);
    if !matches!(
        operation.kind,
        OperationKind::Install | OperationKind::Update
    ) || root.path().to_str() != Some(operation.target.as_str())
        || required(db, operation, "root")? != root_id
        || !apart(root_path.as_path(), state_path.as_path())
        || !apart(root_path.as_path(), programs_path.as_path())
        || !apart(state_path.as_path(), programs_path.as_path())
    {
        return Err(blocked(
            "The recovery entry belongs to a different installation.",
        ));
    }
    Ok(format!(
        "{root_id}|{}|{}",
        state.identity()?,
        programs.identity()?
    ))
}

struct WorkerBytes {
    sha256: String,
    size: u64,
}

impl WorkerBytes {
    fn new(hash: &str, size: u64) -> Result<Self> {
        if hash.len() != 64
            || !hash
                .bytes()
                .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
            || !(1..=windows::MAX_PACKAGE_FILE).contains(&size)
        {
            return Err(blocked("The recovery worker manifest is invalid."));
        }
        Ok(Self {
            sha256: hash.to_owned(),
            size,
        })
    }

    fn bind(&self, directories: &str) -> String {
        format!("{directories}|{}|{}", self.sha256, self.size)
    }

    fn from_receipt(binding: &str, directories: &str) -> Result<Self> {
        let (topology, size) = binding.rsplit_once('|').ok_or_else(missing)?;
        let (topology, hash) = topology.rsplit_once('|').ok_or_else(missing)?;
        if topology != directories {
            return Err(blocked("A recovery directory object has changed."));
        }
        Self::new(hash, size.parse()?)
    }

    fn verify(&self, file: &mut File) -> io::Result<bool> {
        Ok(file.metadata()?.len() == self.size && windows::sha256(file)? == self.sha256)
    }
}

fn publish_at<'a>(
    db: &Catalog,
    operation: &Operation,
    state: &'a Directory,
    root: &'a Directory,
    programs: Directory,
    source: Option<WorkerSource<'_>>,
) -> Result<ReadyRecovery<'a>> {
    let topology = directories(db, operation, state, root, &programs)?;
    let mut supplied = if let Some(source) = source {
        let expected = WorkerBytes::new(source.sha256, source.size)?;
        let mut input = source.directory.open_file(PAYLOAD)?;
        if !expected.verify(&mut input)? {
            return Err(blocked(
                "The packaged recovery worker does not match its manifest.",
            ));
        }
        input.rewind()?;
        save(db, operation, PLAN, &expected.bind(&topology))?;
        Some(input.take(expected.size))
    } else {
        None
    };
    let expected =
        WorkerBytes::from_receipt(&read(db, operation, PLAN)?.ok_or_else(missing)?, &topology)?;
    let worker = WORKER.publish(
        db,
        operation,
        state,
        |file| expected.verify(file),
        supplied.as_mut().map(|file| file as &mut dyn Read),
    )?;
    let bytes = match read(db, operation, LINK_BYTES)? {
        Some(value) => decode_shortcut(&value)?,
        None => {
            let bytes = build_shortcut(&state.path().join(PAYLOAD), state.path())?;
            let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
            save(db, operation, LINK_BYTES, &hex)?;
            bytes
        }
    };
    let link = LINK.publish(
        db,
        operation,
        &programs,
        |file| is_shortcut(file, &bytes),
        Some(&mut Cursor::new(&bytes)),
    )?;
    db.intent(operation, VERIFIED)?;
    db.mark_verified(operation, VERIFIED)?;
    Ok(ReadyRecovery {
        operation: operation.clone(),
        state,
        root,
        _programs: programs,
        worker,
        _link: link,
    })
}

fn open_at<'a>(
    db: &Catalog,
    operation: &Operation,
    state: &'a Directory,
    root: &'a Directory,
    programs: Directory,
) -> Result<ReadyRecovery<'a>> {
    if db.step_pending(operation, VERIFIED)? {
        return Err(missing());
    }
    let topology = directories(db, operation, state, root, &programs)?;
    let expected =
        WorkerBytes::from_receipt(&read(db, operation, PLAN)?.ok_or_else(missing)?, &topology)?;
    let worker = WORKER.open(db, operation, state, |file| expected.verify(file))?;
    let bytes = decode_shortcut(&read(db, operation, LINK_BYTES)?.ok_or_else(missing)?)?;
    let link = LINK.open(db, operation, &programs, |file| is_shortcut(file, &bytes))?;
    Ok(ReadyRecovery {
        operation: operation.clone(),
        state,
        root,
        _programs: programs,
        worker,
        _link: link,
    })
}

fn missing() -> Box<dyn std::error::Error> {
    blocked("The installed Yomikura recovery entry is incomplete. Run verified Setup or request repair.")
}

struct FileSlot {
    leaf: &'static str,
    create: &'static str,
    object: &'static str,
    publish: &'static str,
}

const WORKER: FileSlot = FileSlot {
    leaf: PAYLOAD,
    create: "create-bridge-recovery-worker",
    object: "bridge-recovery-worker-object",
    publish: "publish-bridge-recovery-worker",
};

const LINK: FileSlot = FileSlot {
    leaf: SHORTCUT,
    create: "create-bridge-recovery-link",
    object: "bridge-recovery-link-object",
    publish: "publish-bridge-recovery-link",
};

impl FileSlot {
    fn publish(
        &self,
        db: &Catalog,
        operation: &Operation,
        directory: &Directory,
        verify: impl Fn(&mut File) -> io::Result<bool>,
        source: Option<&mut dyn Read>,
    ) -> Result<File> {
        let recorded = read(db, operation, self.object)?;
        let matches =
            |file: &mut File, identity: &str| Ok(file_identity(file)? == identity && verify(file)?);
        match directory.open_file(self.leaf) {
            Ok(mut file) => {
                db.step_pending(operation, self.publish)?;
                if !matches(&mut file, &recorded.ok_or_else(missing)?)? {
                    return Err(blocked("An unexpected recovery entry was kept."));
                }
                db.mark_verified(operation, self.publish)?;
                return Ok(file);
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => (),
            Err(error) => return Err(error.into()),
        }

        let draft = format!(".{}-{}.pending", self.leaf, operation.id);
        let creating = db.intent(operation, self.create)?;
        let identity = match recorded {
            Some(identity) => identity,
            None if creating && source.is_some() => {
                let pin = directory.create_file(&draft)?;
                let identity = file_identity(&pin)?;
                pin.sync_all()?;
                save(db, operation, self.object, &identity)?;
                identity
            }
            None => return Err(missing()),
        };
        db.mark_verified(operation, self.create)?;

        // A verified draft may survive loss of the final rename, or Setup may
        // vanish after flushing the exact draft bytes and before the intent.
        let mut pin = directory.open_file_for_write(&draft)?;
        if !matches(&mut pin, &identity)? {
            drop(pin);
            let source = source.ok_or_else(missing)?;
            pin = directory.rewrite_file_if(&draft, |file| Ok(file_identity(file)? == identity))?;
            io::copy(source, &mut pin)?;
            if !matches(&mut pin, &identity)? {
                return Err(blocked(
                    "The staged recovery entry does not match its receipt.",
                ));
            }
        }
        pin.sync_all()?;
        drop(pin);
        db.intent(operation, self.publish)?;
        if !directory.rename_file_if(&draft, self.leaf, |file| matches(file, &identity))? {
            return Err(missing());
        }
        let mut file = directory.open_file(self.leaf)?;
        if !matches(&mut file, &identity)? {
            return Err(blocked("The published recovery entry changed."));
        }
        db.mark_verified(operation, self.publish)?;
        Ok(file)
    }

    fn open(
        &self,
        db: &Catalog,
        operation: &Operation,
        directory: &Directory,
        verify: impl FnOnce(&mut File) -> io::Result<bool>,
    ) -> Result<File> {
        if db.step_pending(operation, self.publish)? {
            return Err(missing());
        }
        let mut file = directory.open_file(self.leaf)?;
        if file_identity(&file)? != read(db, operation, self.object)?.ok_or_else(missing)?
            || !verify(&mut file)?
        {
            return Err(blocked("The installed recovery entry changed."));
        }
        Ok(file)
    }
}

// The exact shortcut bytes fit within the existing sealed-evidence bound,
// including the two layers of hex encoding and DPAPI overhead.
const MAX_SHORTCUT: usize = 16 * 1024;

fn decode_shortcut(value: &str) -> Result<Vec<u8>> {
    if value.is_empty()
        || value.len() > MAX_SHORTCUT * 2
        || value.len() % 2 != 0
        || !value.bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        return Err(missing());
    }
    Ok((0..value.len())
        .step_by(2)
        .map(|offset| u8::from_str_radix(&value[offset..offset + 2], 16))
        .collect::<std::result::Result<_, _>>()?)
}

fn is_shortcut(file: &mut File, expected: &[u8]) -> io::Result<bool> {
    if file.metadata()?.len() != expected.len() as u64 {
        return Ok(false);
    }
    file.rewind()?;
    let mut actual = vec![0; expected.len()];
    file.read_exact(&mut actual)?;
    Ok(actual == expected)
}

#[repr(C)]
struct Guid(u32, u16, u16, [u8; 8]);

const FOLDERID_PROGRAMS: Guid = Guid(
    0xa77f5d77,
    0x2e2b,
    0x44c3,
    [0xa6, 0xa2, 0xab, 0xa6, 0x01, 0x05, 0x4a, 0x51],
);

#[link(name = "shell32")]
extern "system" {
    fn SHGetKnownFolderPath(
        id: *const Guid,
        flags: u32,
        token: *mut c_void,
        path: *mut *mut u16,
    ) -> i32;
    fn ILCreateFromPathW(path: *const u16) -> *mut c_void;
    fn ILGetSize(list: *const c_void) -> u32;
    fn ILFree(list: *mut c_void);
    fn SHGetPathFromIDListW(list: *const c_void, path: *mut u16) -> i32;
}

#[link(name = "ole32")]
extern "system" {
    fn CoTaskMemFree(memory: *mut c_void);
    fn CoInitializeEx(reserved: *const c_void, flags: u32) -> i32;
    fn CoUninitialize();
}

fn known_programs() -> io::Result<PathBuf> {
    let mut raw = null_mut();
    // SAFETY: this supplies a valid known-folder ID and writable out pointer.
    let status = unsafe { SHGetKnownFolderPath(&FOLDERID_PROGRAMS, 0, null_mut(), &mut raw) };
    if status < 0 || raw.is_null() {
        return Err(io::Error::other(format!(
            "Windows could not resolve the Start menu folder ({status:#x})."
        )));
    }
    // SAFETY: the successful call returned a NUL-terminated string owned by us.
    let path = unsafe {
        let len = (0..).find(|offset| *raw.add(*offset) == 0).unwrap();
        let path = OsString::from_wide(std::slice::from_raw_parts(raw, len));
        CoTaskMemFree(raw.cast());
        path
    };
    Ok(PathBuf::from(path))
}

#[cfg(yomi_recovery_qualification)]
pub(super) fn qualification_shortcut() -> io::Result<PathBuf> {
    Ok(known_programs()?.join(SHORTCUT))
}

const MAX_PATH: usize = 260;

struct Apartment;

impl Apartment {
    fn init() -> io::Result<Self> {
        // SAFETY: initializes COM on this thread. Drop balances S_OK and S_FALSE.
        let status = unsafe { CoInitializeEx(null(), 2 | 4) };
        if status < 0 {
            return Err(io::Error::other(format!(
                "Windows could not initialize the Shell ({status:#x})."
            )));
        }
        Ok(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: the successfully initialized guard is local to this thread.
        unsafe { CoUninitialize() };
    }
}

struct ShellItem(*mut c_void);

impl Drop for ShellItem {
    fn drop(&mut self) {
        // SAFETY: ILCreateFromPathW returned this owned ITEMIDLIST.
        unsafe { ILFree(self.0) };
    }
}

/// Write the documented MS-SHLLINK structures around the Shell's own absolute
/// file-system ITEMIDLIST. The link contains no relative paths, environment
/// expansion, or link tracking data. Its working directory is external too.
fn build_shortcut(image: &Path, cwd: &Path) -> io::Result<Vec<u8>> {
    let mut path: Vec<_> = image.as_os_str().encode_wide().collect();
    if path.len() >= MAX_PATH || path.contains(&0) {
        return Err(io::Error::other(
            "The installed recovery worker path is too long for the Windows Shell.",
        ));
    }
    path.push(0);
    let _apartment = Apartment::init()?;
    // SAFETY: path is a valid, NUL-terminated UTF-16 path within MAX_PATH.
    let raw = unsafe { ILCreateFromPathW(path.as_ptr()) };
    if raw.is_null() {
        return Err(io::Error::other(
            "Windows could not identify the recovery worker for the Start menu.",
        ));
    }
    let item = ShellItem(raw);
    let mut resolved = [0u16; MAX_PATH];
    // SAFETY: `item` is a live ITEMIDLIST and `resolved` is a MAX_PATH buffer.
    if unsafe { SHGetPathFromIDListW(item.0, resolved.as_mut_ptr()) } == 0 {
        return Err(io::Error::other(
            "Windows did not return a recovery worker filesystem target.",
        ));
    }
    let len = resolved
        .iter()
        .position(|unit| *unit == 0)
        .ok_or_else(|| io::Error::other("Windows returned an invalid recovery worker path."))?;
    if !OsString::from_wide(&resolved[..len]).eq_ignore_ascii_case(image.as_os_str()) {
        return Err(io::Error::other(
            "The Windows Shell resolved a different recovery worker.",
        ));
    }

    // SAFETY: ILGetSize returns the byte count of the live Shell list.
    let size = unsafe { ILGetSize(item.0) } as usize;
    if !(2..MAX_SHORTCUT).contains(&size) {
        return Err(io::Error::other(
            "Windows returned an invalid recovery worker item.",
        ));
    }
    // SAFETY: the allocation is live and holds the reported byte count.
    let item_bytes = unsafe { std::slice::from_raw_parts(item.0.cast::<u8>(), size) };
    let mut link = vec![0; 0x4c];
    let clsid = [1, 0x14, 2, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46];
    let flags = 1u32 | 0x10 | 0x20 | 0x80 | 0x100 | 0x8000 | 0x40000 | 0x100000 | 0x200000;
    link[0] = 0x4c;
    link[4..20].copy_from_slice(&clsid);
    link[20..24].copy_from_slice(&flags.to_le_bytes());
    link[24] = 0x80; // FILE_ATTRIBUTE_NORMAL
    link[60] = 1; // SW_SHOWNORMAL
    link.extend((size as u16).to_le_bytes());
    link.extend(item_bytes);
    for value in [cwd.as_os_str(), OsStr::new(VERB)] {
        let wide: Vec<_> = value.encode_wide().collect();
        link.extend((wide.len() as u16).to_le_bytes());
        for unit in wide {
            link.extend(unit.to_le_bytes());
        }
    }
    link.extend(0u32.to_le_bytes()); // TerminalBlock, no ExtraData blocks.
    if link.len() > MAX_SHORTCUT {
        return Err(io::Error::other(
            "The recovery shortcut exceeds the journal bound.",
        ));
    }
    Ok(link)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> io::Result<Self> {
            let base = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .ok_or_else(|| io::Error::other("Use a disposable test root."))?;
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = base.join(format!(
                "yomikura-bridge-recovery-{}-{now}",
                std::process::id()
            ));
            fs::create_dir(&path)?;
            Ok(Self(path))
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for (child, names) in [
                (
                    "state",
                    &[
                        PAYLOAD,
                        "catalog.sqlite3",
                        "catalog.sqlite3-journal",
                        "maintenance.lock",
                    ][..],
                ),
                ("programs", &[SHORTCUT][..]),
                ("scratch", &[PAYLOAD][..]),
                ("install", &[][..]),
            ] {
                let dir = self.0.join(child);
                for name in names {
                    let _ = fs::remove_file(dir.join(name));
                }
                let _ = fs::remove_dir(dir);
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn installed_worker_and_link_reopen_after_the_source_is_removed() -> Result<()> {
        let fixture = Fixture::new()?;
        let parent = Directory::open(&fixture.0)?;
        let state = parent.create_child("state")?;
        let root = parent.create_child("install")?;
        let scratch = parent.create_child("scratch")?;
        parent.create_child("programs")?;
        let programs = || parent.open_child("programs");
        let source = scratch.path().join(PAYLOAD);
        fs::copy(std::env::current_exe()?, &source)?;
        let mut image = scratch.open_file(PAYLOAD)?;
        let sha256 = windows::sha256(&mut image)?;
        let size = image.metadata()?.len();
        drop(image);
        let db = Catalog::open(state.path())?;
        let operation = super::super::begin(
            &db,
            OperationKind::Update,
            root.path().to_str().unwrap(),
            &[("root", &root.identity()?)],
        )?;
        let published = publish_at(
            &db,
            &operation,
            &state,
            &root,
            programs()?,
            Some(WorkerSource {
                directory: &scratch,
                sha256: &sha256,
                size,
            }),
        )?;
        assert!(published.check_invoked_path().is_err());
        drop(published);
        fs::remove_file(&source)?;
        drop(db);
        let db = Catalog::open_existing(state.path())?;
        assert!(open_at(&db, &operation, &state, &root, programs()?).is_ok());
        assert!(publish_at(&db, &operation, &state, &root, programs()?, None).is_ok());
        let link = programs()?.path().join(SHORTCUT);
        let bytes = fs::read(&link)?;
        fs::remove_file(&link)?;
        fs::write(&link, &bytes)?;
        assert!(open_at(&db, &operation, &state, &root, programs()?).is_err());
        assert!(publish_at(&db, &operation, &state, &root, programs()?, None).is_err());
        assert_eq!(fs::read(link)?, bytes);
        Ok(())
    }
}
