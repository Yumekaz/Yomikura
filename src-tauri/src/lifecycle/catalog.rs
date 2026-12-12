//! Local lifecycle metadata only. Callers must verify Windows paths and
//! filesystem effects independently of every record in this catalog.

mod generations;
pub(super) use generations::GenerationSelection;
use generations::GENERATION_SCHEMA;

use std::{
    ffi::{c_char, c_int, c_void, CString},
    fmt,
    fs::{self, File, OpenOptions},
    io,
    os::windows::{
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::Path,
    ptr, slice,
};

const SQLITE_OK: c_int = 0;
const SQLITE_ROW: c_int = 100;
const SQLITE_DONE: c_int = 101;
const SQLITE_INTEGER: c_int = 1;
const SQLITE_TEXT: c_int = 3;
const SQLITE_OPEN_READWRITE: c_int = 0x2;
const SQLITE_OPEN_CREATE: c_int = 0x4;
const SQLITE_OPEN_NOFOLLOW: c_int = 0x0100_0000;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
const FILE_READ_ATTRIBUTES: u32 = 0x80;
const FILE_SHARE_READ_WRITE: u32 = 3;
const FILE_SHARE_ALL: u32 = 7;
const APPLICATION_ID: i64 = 0x594f4d49;
const SCHEMA_VERSION: i64 = 1;
const GENERATION_SCHEMA_VERSION: i64 = 2;

// The SDK's import library addresses Windows' maintained SQLite implementation.
#[link(name = "winsqlite3")]
extern "C" {
    fn sqlite3_open_v2(
        filename: *const c_char,
        db: *mut *mut c_void,
        flags: c_int,
        vfs: *const c_char,
    ) -> c_int;
    fn sqlite3_close(db: *mut c_void) -> c_int;
    fn sqlite3_prepare_v2(
        db: *mut c_void,
        sql: *const c_char,
        size: c_int,
        statement: *mut *mut c_void,
        tail: *mut *const c_char,
    ) -> c_int;
    fn sqlite3_bind_int64(statement: *mut c_void, index: c_int, value: i64) -> c_int;
    fn sqlite3_bind_text(
        statement: *mut c_void,
        index: c_int,
        value: *const c_char,
        size: c_int,
        destructor: Option<unsafe extern "C" fn(*mut c_void)>,
    ) -> c_int;
    fn sqlite3_step(statement: *mut c_void) -> c_int;
    fn sqlite3_finalize(statement: *mut c_void) -> c_int;
    fn sqlite3_column_count(statement: *mut c_void) -> c_int;
    fn sqlite3_column_type(statement: *mut c_void, column: c_int) -> c_int;
    fn sqlite3_column_int64(statement: *mut c_void, column: c_int) -> i64;
    fn sqlite3_column_text(statement: *mut c_void, column: c_int) -> *const u8;
    fn sqlite3_column_bytes(statement: *mut c_void, column: c_int) -> c_int;
    fn sqlite3_last_insert_rowid(db: *mut c_void) -> i64;
    fn sqlite3_limit(db: *mut c_void, id: c_int, limit: c_int) -> c_int;
}

#[repr(C)]
struct FileInformation {
    attributes: u32,
    creation_time: [u32; 2],
    access_time: [u32; 2],
    write_time: [u32; 2],
    volume_serial: u32,
    size: [u32; 2],
    links: u32,
    index: [u32; 2],
}

#[link(name = "kernel32")]
extern "system" {
    fn GetFileInformationByHandle(handle: *mut c_void, info: *mut c_void) -> i32;
}

#[derive(Debug)]
pub enum CatalogError {
    Busy,
    UnsafeStorage,
    Io(io::Error),
    Database(c_int),
    UnsupportedSchema,
    InvalidRequest,
    RecoveryRequired,
    JournalConflict,
}

impl fmt::Display for CatalogError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Busy => formatter.write_str("Another Yomikura maintenance operation is running."),
            Self::UnsafeStorage => formatter.write_str("Lifecycle storage could not be verified."),
            Self::Io(error) => write!(formatter, "Lifecycle storage is unavailable ({error})."),
            Self::Database(code) => write!(
                formatter,
                "The lifecycle catalog reported SQLite error {code}."
            ),
            Self::UnsupportedSchema => formatter
                .write_str("The lifecycle catalog requires a supported schema or recovery."),
            Self::InvalidRequest => formatter.write_str("The lifecycle request is invalid."),
            Self::RecoveryRequired => {
                formatter.write_str("An interrupted lifecycle operation must be reconciled first.")
            }
            Self::JournalConflict => {
                formatter.write_str("The lifecycle journal state could not be verified.")
            }
        }
    }
}

impl std::error::Error for CatalogError {}

impl From<io::Error> for CatalogError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

pub(super) type Result<T> = std::result::Result<T, CatalogError>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OperationKind {
    Install,
    Update,
    Uninstall,
    Reset,
}

impl OperationKind {
    fn key(self) -> &'static str {
        match self {
            Self::Install => "install",
            Self::Update => "update",
            Self::Uninstall => "uninstall",
            Self::Reset => "reset",
        }
    }

    fn parse(value: &str) -> Result<Self> {
        match value {
            "install" => Ok(Self::Install),
            "update" => Ok(Self::Update),
            "uninstall" => Ok(Self::Uninstall),
            "reset" => Ok(Self::Reset),
            _ => Err(CatalogError::JournalConflict),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Complete,
    RolledBack,
    Failed,
}

impl Outcome {
    fn key(self) -> &'static str {
        match self {
            Self::Complete => "complete",
            Self::RolledBack => "rolled-back",
            Self::Failed => "failed",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Operation {
    pub id: i64,
    pub kind: OperationKind,
    pub target: String,
}

const SCHEMA: &[(&str, &str)] = &[
    (
        "operation_evidence",
        "CREATE TABLE operation_evidence (
             operation_id INTEGER NOT NULL REFERENCES operations(id),
             name TEXT NOT NULL,
             value TEXT NOT NULL,
             PRIMARY KEY (operation_id, name)
         )",
    ),
    (
        "operation_steps",
        "CREATE TABLE operation_steps (
             operation_id INTEGER NOT NULL REFERENCES operations(id),
             name TEXT NOT NULL,
             verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
             PRIMARY KEY (operation_id, name)
         )",
    ),
    (
        "operations",
        "CREATE TABLE operations (
             id INTEGER PRIMARY KEY,
             kind TEXT NOT NULL CHECK (kind IN ('install', 'update', 'uninstall', 'reset')),
             target TEXT NOT NULL,
             state TEXT NOT NULL CHECK (state IN ('pending', 'complete', 'rolled-back', 'failed')),
             created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
             finished_at TEXT,
             CHECK ((state = 'pending') = (finished_at IS NULL))
         )",
    ),
    (
        "legacy_observations",
        "CREATE TABLE legacy_observations (
             recorded_path TEXT NOT NULL PRIMARY KEY,
             first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
         )",
    ),
    (
        "one_pending_operation",
        "CREATE UNIQUE INDEX one_pending_operation ON operations(state) WHERE state = 'pending'",
    ),
];

#[derive(Clone, Copy)]
enum OpenMode {
    LegacySetup,
    Existing,
}

enum Param<'a> {
    Integer(i64),
    Text(&'a str),
}

#[derive(Debug, PartialEq, Eq)]
enum Cell {
    Integer(i64),
    Text(String),
}

struct Connection(*mut c_void);
struct Statement(*mut c_void);

impl Drop for Connection {
    fn drop(&mut self) {
        // All statements are scoped to Connection::query.
        unsafe { sqlite3_close(self.0) };
    }
}

impl Drop for Statement {
    fn drop(&mut self) {
        unsafe { sqlite3_finalize(self.0) };
    }
}

fn checked(code: c_int) -> Result<()> {
    if code == SQLITE_OK {
        Ok(())
    } else {
        Err(CatalogError::Database(code))
    }
}

impl Connection {
    fn open(path: &Path, mode: OpenMode) -> Result<Self> {
        let filename = CString::new(path.to_str().ok_or(CatalogError::UnsafeStorage)?)
            .map_err(|_| CatalogError::UnsafeStorage)?;
        let mut handle = ptr::null_mut();
        let mut flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_NOFOLLOW;
        if matches!(mode, OpenMode::LegacySetup) {
            flags |= SQLITE_OPEN_CREATE;
        }
        let code = unsafe { sqlite3_open_v2(filename.as_ptr(), &mut handle, flags, ptr::null()) };
        if handle.is_null() {
            return Err(CatalogError::Database(code));
        }
        let connection = Self(handle);
        checked(code)?;
        // Bound allocations when reading a malformed or altered catalog.
        unsafe { sqlite3_limit(connection.0, 0, 512 * 1024) };
        Ok(connection)
    }

    fn query(&self, sql: &str, params: &[Param<'_>]) -> Result<Vec<Vec<Cell>>> {
        let sql = CString::new(sql).map_err(|_| CatalogError::InvalidRequest)?;
        let mut raw = ptr::null_mut();
        checked(unsafe {
            sqlite3_prepare_v2(self.0, sql.as_ptr(), -1, &mut raw, ptr::null_mut())
        })?;
        if raw.is_null() {
            return Err(CatalogError::InvalidRequest);
        }
        let statement = Statement(raw);
        // String parameters outlive statement finalization, so SQLite can use SQLITE_STATIC.
        for (index, value) in (1..).zip(params) {
            let code = match value {
                Param::Integer(number) => unsafe {
                    sqlite3_bind_int64(statement.0, index, *number)
                },
                Param::Text(text) => {
                    let len =
                        c_int::try_from(text.len()).map_err(|_| CatalogError::InvalidRequest)?;
                    unsafe {
                        sqlite3_bind_text(statement.0, index, text.as_ptr().cast(), len, None)
                    }
                }
            };
            checked(code)?;
        }
        let mut rows = Vec::new();
        loop {
            match unsafe { sqlite3_step(statement.0) } {
                SQLITE_DONE => return Ok(rows),
                SQLITE_ROW => {
                    let count = unsafe { sqlite3_column_count(statement.0) };
                    let row = (0..count)
                        .map(|column| statement.cell(column))
                        .collect::<Result<_>>()?;
                    rows.push(row);
                }
                code => return Err(CatalogError::Database(code)),
            }
        }
    }

    fn transaction<T>(&self, work: impl FnOnce() -> Result<T>) -> Result<T> {
        self.query("BEGIN IMMEDIATE", &[])?;
        let result = work().and_then(|value| {
            self.query("COMMIT", &[])?;
            Ok(value)
        });
        if result.is_err() {
            let _ = self.query("ROLLBACK", &[]);
        }
        result
    }
}

impl Statement {
    fn cell(&self, index: c_int) -> Result<Cell> {
        // SQL queries return only non-null INTEGER and TEXT columns.
        match unsafe { sqlite3_column_type(self.0, index) } {
            SQLITE_INTEGER => Ok(Cell::Integer(unsafe {
                sqlite3_column_int64(self.0, index)
            })),
            SQLITE_TEXT => {
                let bytes = unsafe { sqlite3_column_text(self.0, index) };
                let size = unsafe { sqlite3_column_bytes(self.0, index) };
                if bytes.is_null() || !(0..=256 * 1024).contains(&size) {
                    return Err(CatalogError::JournalConflict);
                }
                let bytes = unsafe { slice::from_raw_parts(bytes, size as usize) };
                String::from_utf8(bytes.to_vec())
                    .map(Cell::Text)
                    .map_err(|_| CatalogError::JournalConflict)
            }
            _ => Err(CatalogError::JournalConflict),
        }
    }
}

pub struct Catalog {
    // Drop the database before releasing the interprocess lease.
    db: Connection,
    _file: File,
    _lease: File,
}

impl Catalog {
    /// Opens the catalog beneath a caller-validated, pinned ordinary directory.
    /// Keep that directory capability alive while the catalog is open.
    pub fn open(directory: &Path) -> Result<Self> {
        Self::open_with_mode(directory, OpenMode::LegacySetup)
    }

    /// Use for recovery. Never initialize a missing or empty database.
    pub fn open_existing(directory: &Path) -> Result<Self> {
        Self::open_with_mode(directory, OpenMode::Existing)
    }

    /// Verify that the existing lease is for the expected pinned P0 state.
    pub(super) fn require_legacy_schema(&self, directory: &Path) -> Result<()> {
        let registered = OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .share_mode(FILE_SHARE_ALL)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(directory.join("catalog.sqlite3"))?;
        if crate::paths::file_identity(&self._file)? != crate::paths::file_identity(&registered)? {
            return Err(CatalogError::UnsafeStorage);
        }
        if self.db.query("PRAGMA application_id", &[])? != [vec![Cell::Integer(APPLICATION_ID)]]
            || self.db.query("PRAGMA user_version", &[])? != [vec![Cell::Integer(SCHEMA_VERSION)]]
            || !self.schema_matches(false)?
        {
            return Err(CatalogError::UnsupportedSchema);
        }
        Ok(())
    }

    fn open_with_mode(directory: &Path, mode: OpenMode) -> Result<Self> {
        let directory_metadata = fs::symlink_metadata(directory)?;
        if !directory.is_absolute()
            || !directory_metadata.is_dir()
            || directory_metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
        {
            return Err(CatalogError::UnsafeStorage);
        }
        let lease = OpenOptions::new()
            .read(true)
            .write(true)
            .create(matches!(mode, OpenMode::LegacySetup))
            .share_mode(0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(directory.join("maintenance.lock"))
            .map_err(|error| match error.raw_os_error() {
                Some(32 | 33) => CatalogError::Busy,
                _ => CatalogError::Io(error),
            })?;
        check_ordinary_file(&lease)?;
        // DELETE journaling permits a rollback journal after interruption.
        // WAL and shared-memory sidecars are not part of this format.
        for name in ["catalog.sqlite3-wal", "catalog.sqlite3-shm"] {
            match fs::symlink_metadata(directory.join(name)) {
                Ok(_) => return Err(CatalogError::UnsafeStorage),
                Err(error) if error.kind() == io::ErrorKind::NotFound => (),
                Err(error) => return Err(error.into()),
            }
        }
        match OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .share_mode(FILE_SHARE_ALL)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(directory.join("catalog.sqlite3-journal"))
        {
            Ok(journal) => check_ordinary_file(&journal)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => (),
            Err(error) => return Err(error.into()),
        }
        let path = directory.join("catalog.sqlite3");
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(matches!(mode, OpenMode::LegacySetup))
            .share_mode(FILE_SHARE_READ_WRITE)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(&path)?;
        check_ordinary_file(&file)?;
        let catalog = Self {
            db: Connection::open(&path, mode)?,
            _file: file,
            _lease: lease,
        };
        catalog.open_schema(mode)?;
        Ok(catalog)
    }

    fn schema_matches(&self, generation_schema: bool) -> Result<bool> {
        let actual = self.db.query(
            "SELECT name, sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY name",
            &[],
        )?;
        let mut expected = SCHEMA.to_vec();
        if generation_schema {
            expected.extend_from_slice(GENERATION_SCHEMA);
        }
        expected.sort_unstable_by_key(|(name, _)| *name);
        let expected: Vec<_> = expected
            .into_iter()
            .map(|(name, ddl)| vec![Cell::Text(name.to_owned()), Cell::Text(ddl.to_owned())])
            .collect();
        Ok(actual == expected)
    }

    fn open_schema(&self, mode: OpenMode) -> Result<()> {
        let version = self.db.query("PRAGMA user_version", &[])?;
        let id = self.db.query("PRAGMA application_id", &[])?;
        let empty = matches!(mode, OpenMode::LegacySetup)
            && version.as_slice() == [vec![Cell::Integer(0)]]
            && id.as_slice() == [vec![Cell::Integer(0)]]
            && self
                .db
                .query("SELECT 1 FROM sqlite_master LIMIT 1", &[])?
                .is_empty();
        if !empty {
            let generation_schema = matches!(mode, OpenMode::Existing)
                && version.as_slice() == [vec![Cell::Integer(GENERATION_SCHEMA_VERSION)]];
            if id.as_slice() != [vec![Cell::Integer(APPLICATION_ID)]]
                || (!generation_schema
                    && version.as_slice() != [vec![Cell::Integer(SCHEMA_VERSION)]])
                || !self.schema_matches(generation_schema)?
            {
                return Err(CatalogError::UnsupportedSchema);
            }
        }
        if self.db.query("PRAGMA journal_mode = DELETE", &[])?
            != [vec![Cell::Text("delete".into())]]
        {
            return Err(CatalogError::UnsafeStorage);
        }
        self.db.query("PRAGMA synchronous = EXTRA", &[])?;
        self.db.query("PRAGMA trusted_schema = OFF", &[])?;
        self.db.query("PRAGMA foreign_keys = ON", &[])?;
        if empty {
            self.db.transaction(|| {
                for (_, ddl) in SCHEMA {
                    self.db.query(ddl, &[])?;
                }
                self.db
                    .query(&format!("PRAGMA application_id = {APPLICATION_ID}"), &[])?;
                self.db
                    .query(&format!("PRAGMA user_version = {SCHEMA_VERSION}"), &[])?;
                Ok(())
            })?;
        }
        if self.db.query("PRAGMA quick_check(1)", &[])? != [vec![Cell::Text("ok".into())]] {
            return Err(CatalogError::JournalConflict);
        }
        if matches!(mode, OpenMode::Existing)
            && version == [vec![Cell::Integer(GENERATION_SCHEMA_VERSION)]]
        {
            let installs = self
                .db
                .query("SELECT installation FROM generation_selection LIMIT 2", &[])?;
            let [row] = installs.as_slice() else {
                return Err(CatalogError::JournalConflict);
            };
            let [Cell::Text(installation)] = row.as_slice() else {
                return Err(CatalogError::JournalConflict);
            };
            if !self.db.query("PRAGMA foreign_key_check", &[])?.is_empty()
                || self.generation_selection(installation)?.is_none()
            {
                return Err(CatalogError::JournalConflict);
            }
        }
        Ok(())
    }

    pub fn pending(&self) -> Result<Vec<Operation>> {
        self.db.query("SELECT id, kind, target FROM operations WHERE state = 'pending' ORDER BY id LIMIT 2", &[])?
            .into_iter().map(operation_from).collect()
    }

    #[cfg(test)]
    fn begin(&self, kind: OperationKind, target: &str) -> Result<Operation> {
        self.begin_with_evidence(kind, target, &[])
    }

    pub fn begin_with_evidence(
        &self,
        kind: OperationKind,
        target: &str,
        entries: &[(&str, &str)],
    ) -> Result<Operation> {
        self.begin_operation(kind, target, entries, None)
    }

    fn begin_operation(
        &self,
        kind: OperationKind,
        target: &str,
        entries: &[(&str, &str)],
        fallback: Option<(&str, &GenerationSelection)>,
    ) -> Result<Operation> {
        validate_text(target, 32 * 1024)?;
        if entries.len() > 32
            || entries.iter().map(|(_, value)| value.len()).sum::<usize>() > 512 * 1024
        {
            return Err(CatalogError::InvalidRequest);
        }
        self.db.transaction(|| {
            if !self.pending()?.is_empty() {
                return Err(CatalogError::RecoveryRequired);
            }
            let generation_schema = self.db.query("PRAGMA user_version", &[])?
                == [vec![Cell::Integer(GENERATION_SCHEMA_VERSION)]];
            match fallback {
                Some((installation, failed)) => {
                    if !generation_schema
                        || failed.launch_state != "pending"
                        || failed.launch_nonce.is_none()
                        || failed.previous.is_none()
                        || self.generation_selection(installation)?.as_ref() != Some(failed)
                    {
                        return Err(CatalogError::RecoveryRequired);
                    }
                }
                None if generation_schema => {
                    let rows = self
                        .db
                        .query("SELECT installation FROM generation_selection LIMIT 2", &[])?;
                    let [row] = rows.as_slice() else {
                        return Err(CatalogError::JournalConflict);
                    };
                    let [Cell::Text(installation)] = row.as_slice() else {
                        return Err(CatalogError::JournalConflict);
                    };
                    let selection = self
                        .generation_selection(installation)?
                        .ok_or(CatalogError::JournalConflict)?;
                    if selection.target != target || selection.launch_state != "healthy" {
                        return Err(CatalogError::RecoveryRequired);
                    }
                }
                None => {}
            }
            self.db.query(
                "INSERT INTO operations(kind, target, state) VALUES (?1, ?2, 'pending')",
                &[Param::Text(kind.key()), Param::Text(target)],
            )?;
            let operation = Operation {
                id: unsafe { sqlite3_last_insert_rowid(self.db.0) },
                kind,
                target: target.to_owned(),
            };
            for &(name, value) in entries {
                self.set_evidence(&operation, name, value)?;
            }
            if let Some((_, failed)) = fallback {
                super::generation_journal::save(
                    self,
                    &operation,
                    "fallback-selection",
                    &failed.proof_value(),
                )?;
            }
            Ok(operation)
        })
    }

    fn require_pending(&self, operation: &Operation) -> Result<()> {
        if self.pending()?.as_slice() == [operation.clone()] {
            Ok(())
        } else {
            Err(CatalogError::JournalConflict)
        }
    }

    pub fn set_evidence(&self, operation: &Operation, name: &str, value: &str) -> Result<()> {
        validate_name(name)?;
        if !value.is_empty() {
            validate_text(value, 256 * 1024)?;
        }
        self.require_pending(operation)?;
        self.db.query(
            "INSERT OR IGNORE INTO operation_evidence(operation_id, name, value) VALUES (?1, ?2, ?3)",
            &[Param::Integer(operation.id), Param::Text(name), Param::Text(value)],
        )?;
        match self.evidence(operation, name)? {
            Some(recorded) if recorded == value => Ok(()),
            _ => Err(CatalogError::JournalConflict),
        }
    }

    /// Evidence from the active journal or a completed receipt. It is a hint
    /// for independent verification and cannot grant permission to mutate files.
    pub fn evidence(&self, operation: &Operation, name: &str) -> Result<Option<String>> {
        validate_name(name)?;
        let rows = self.db.query(
            "SELECT e.value FROM operation_evidence e JOIN operations o ON o.id = e.operation_id
             WHERE o.id = ?1 AND o.kind = ?2 AND o.target = ?3 AND e.name = ?4",
            &[
                Param::Integer(operation.id),
                Param::Text(operation.kind.key()),
                Param::Text(&operation.target),
                Param::Text(name),
            ],
        )?;
        match rows.as_slice() {
            [] => Ok(None),
            [row] => match row.as_slice() {
                [Cell::Text(value)] => Ok(Some(value.clone())),
                _ => Err(CatalogError::JournalConflict),
            },
            _ => Err(CatalogError::JournalConflict),
        }
    }

    pub fn latest_complete_install(&self, target: &str) -> Result<Option<Operation>> {
        Ok(self
            .latest_complete_deployment(target)?
            .filter(|operation| {
                matches!(
                    operation.kind,
                    OperationKind::Install | OperationKind::Update
                )
            }))
    }

    pub fn latest_complete_uninstall(&self, target: &str) -> Result<Option<Operation>> {
        Ok(self
            .latest_complete_deployment(target)?
            .filter(|operation| operation.kind == OperationKind::Uninstall))
    }

    fn latest_complete_deployment(&self, target: &str) -> Result<Option<Operation>> {
        validate_text(target, 32 * 1024)?;
        let rows = self.db.query(
            "SELECT id, kind, target FROM operations
             WHERE target = ?1 AND state = 'complete' AND kind IN ('install', 'update', 'uninstall')
             ORDER BY id DESC LIMIT 1",
            &[Param::Text(target)],
        )?;
        rows.into_iter().next().map(operation_from).transpose()
    }

    /// Persists intent before work. True means a new or interrupted effect
    /// still needs independent verification. False reports a prior checkpoint.
    pub fn intent(&self, operation: &Operation, name: &str) -> Result<bool> {
        validate_name(name)?;
        self.require_pending(operation)?;
        self.db.query(
            "INSERT OR IGNORE INTO operation_steps(operation_id, name) VALUES (?1, ?2)",
            &[Param::Integer(operation.id), Param::Text(name)],
        )?;
        self.step_pending(operation, name)
    }

    pub(super) fn step_pending(&self, operation: &Operation, name: &str) -> Result<bool> {
        let rows = self.db.query(
            "SELECT verified FROM operation_steps WHERE operation_id = ?1 AND name = ?2",
            &[Param::Integer(operation.id), Param::Text(name)],
        )?;
        match rows.as_slice() {
            [row] if row == &[Cell::Integer(0)] => Ok(true),
            [row] if row == &[Cell::Integer(1)] => Ok(false),
            _ => Err(CatalogError::JournalConflict),
        }
    }

    /// Call only after checking the expected effect outside SQLite.
    pub fn mark_verified(&self, operation: &Operation, name: &str) -> Result<()> {
        validate_name(name)?;
        self.require_pending(operation)?;
        if name == "verified-shell"
            && (self.db.query("PRAGMA user_version", &[])?
                != [vec![Cell::Integer(GENERATION_SCHEMA_VERSION)]]
                || self
                    .db
                    .query(
                        "SELECT 1 FROM generation_selection WHERE operation_id=?1",
                        &[Param::Integer(operation.id)],
                    )?
                    .is_empty())
        {
            return Err(CatalogError::RecoveryRequired);
        }
        if self.step_pending(operation, name)? {
            self.db.query(
                "UPDATE operation_steps SET verified = 1 WHERE operation_id = ?1 AND name = ?2",
                &[Param::Integer(operation.id), Param::Text(name)],
            )?;
        }
        Ok(())
    }

    /// Failure and rollback outcomes are explicit decisions after the caller
    /// has reconciled the filesystem. Ambiguous operations must stay pending.
    pub fn finish(&self, operation: &Operation, outcome: Outcome) -> Result<()> {
        self.db.transaction(|| {
            self.require_pending(operation)?;
            let generation_catalog = self.db.query("PRAGMA user_version", &[])?
                == [vec![Cell::Integer(GENERATION_SCHEMA_VERSION)]];
            let selection_committed = generation_catalog && !self.db.query(
                    "SELECT 1 FROM generation_selection WHERE operation_id=?1",
                    &[Param::Integer(operation.id)],
                )?.is_empty();
            if generation_catalog
                && operation.kind == OperationKind::Update
                && outcome != Outcome::Failed
                && !selection_committed
            {
                return Err(CatalogError::RecoveryRequired);
            }
            if selection_committed {
                let steps = self.db.query(
                    "SELECT name FROM operation_steps WHERE operation_id=?1 AND verified=1
                     AND name IN ('verified-shell', 'generation-fallback') ORDER BY name",
                    &[Param::Integer(operation.id)],
                )?;
                let required = match outcome {
                    Outcome::Complete => vec![vec![Cell::Text("verified-shell".into())]],
                    Outcome::RolledBack => vec![vec![Cell::Text("generation-fallback".into())], vec![Cell::Text("verified-shell".into())]],
                    Outcome::Failed => return Err(CatalogError::RecoveryRequired),
                };
                if steps != required {
                    return Err(CatalogError::RecoveryRequired);
                }
            }
            if outcome == Outcome::Complete || selection_committed {
                let rows = self.db.query(
                    "SELECT count(*) > 0 AND min(verified) = 1 FROM operation_steps WHERE operation_id = ?1",
                    &[Param::Integer(operation.id)],
                )?;
                if rows != [vec![Cell::Integer(1)]] {
                    return Err(CatalogError::JournalConflict);
                }
            }
            self.db.query(
                "UPDATE operations SET state = ?1, finished_at = CURRENT_TIMESTAMP WHERE id = ?2",
                &[Param::Text(outcome.key()), Param::Integer(operation.id)],
            )?;
            Ok(())
        })
    }

    /// Imports bounded, untrusted text as discovery evidence only.
    pub fn record_legacy_observations(&self, list: &str) -> Result<usize> {
        if list.len() > 256 * 1024 || list.lines().take(4097).count() > 4096 {
            return Err(CatalogError::InvalidRequest);
        }
        self.db.transaction(|| {
            for path in list.lines().map(str::trim).filter(|line| !line.is_empty()) {
                if validate_text(path, 32 * 1024).is_ok() {
                    self.db.query(
                        "INSERT OR IGNORE INTO legacy_observations(recorded_path) VALUES (?1)",
                        &[Param::Text(path)],
                    )?;
                }
            }
            match self
                .db
                .query("SELECT count(*) FROM legacy_observations", &[])?
                .as_slice()
            {
                [row] => match row.as_slice() {
                    [Cell::Integer(size)] => {
                        usize::try_from(*size).map_err(|_| CatalogError::JournalConflict)
                    }
                    _ => Err(CatalogError::JournalConflict),
                },
                _ => Err(CatalogError::JournalConflict),
            }
        })
    }
}

fn check_ordinary_file(file: &File) -> Result<()> {
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(CatalogError::UnsafeStorage);
    }
    let mut info = std::mem::MaybeUninit::<FileInformation>::uninit();
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr().cast()) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    if unsafe { info.assume_init() }.links != 1 {
        return Err(CatalogError::UnsafeStorage);
    }
    Ok(())
}

fn validate_text(value: &str, limit: usize) -> Result<()> {
    if value.is_empty() || value.len() > limit || value.chars().any(char::is_control) {
        return Err(CatalogError::InvalidRequest);
    }
    Ok(())
}

fn validate_name(value: &str) -> Result<()> {
    if value.is_empty()
        || value.len() > 64
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    {
        return Err(CatalogError::InvalidRequest);
    }
    Ok(())
}

fn operation_from(row: Vec<Cell>) -> Result<Operation> {
    match row.as_slice() {
        [Cell::Integer(id), Cell::Text(kind), Cell::Text(target)] if *id > 0 => {
            validate_text(target, 32 * 1024)?;
            Ok(Operation {
                id: *id,
                kind: OperationKind::parse(kind)?,
                target: target.clone(),
            })
        }
        _ => Err(CatalogError::JournalConflict),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };

    struct Scratch(PathBuf);

    impl Scratch {
        fn new() -> Self {
            let stamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "yomikura-lifecycle-catalog-{}-{stamp}",
                std::process::id()
            ));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            for entry in fs::read_dir(&self.0).unwrap().flatten() {
                let _ = fs::remove_file(entry.path());
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn existing_open_does_not_initialize_missing_or_empty_catalog() {
        let root = Scratch::new();
        assert!(Catalog::open_existing(&root.0).is_err());
        assert!(!root.0.join("maintenance.lock").exists());
        let catalog = Catalog::open(&root.0).unwrap();
        drop(catalog);
        let path = root.0.join("catalog.sqlite3");
        fs::write(&path, []).unwrap();
        assert!(matches!(
            Catalog::open_existing(&root.0),
            Err(CatalogError::UnsupportedSchema)
        ));
        assert_eq!(fs::metadata(path).unwrap().len(), 0);
    }

    #[test]
    fn generation_cutover_requires_verified_prerequisites_and_survives_reopen() {
        let root = Scratch::new();
        let catalog = Catalog::open(&root.0).unwrap();
        let operation = catalog
            .begin_with_evidence(
                OperationKind::Update,
                "verified-root",
                &[("p0", "retained")],
            )
            .unwrap();
        let steps = [
            "recovery-entry",
            "launcher-registration",
            "verified-generation",
            "quiesced",
            "trial-verified",
        ];
        for step in steps {
            catalog.intent(&operation, step).unwrap();
        }
        let manifest = "a".repeat(64);
        for step in steps {
            assert!(matches!(
                catalog.cutover_generations(&operation, "root-object", &manifest),
                Err(CatalogError::RecoveryRequired)
            ));
            assert!(catalog.schema_matches(false).unwrap());
            catalog.mark_verified(&operation, step).unwrap();
        }
        stage_proof(&catalog, &operation, &manifest);
        assert!(matches!(
            catalog.cutover_generations(&operation, "root-object", &"b".repeat(64)),
            Err(CatalogError::JournalConflict)
        ));
        assert!(catalog.schema_matches(false).unwrap());
        catalog
            .cutover_generations(&operation, "root-object", &manifest)
            .unwrap();
        drop(catalog);

        assert!(matches!(
            Catalog::open(&root.0),
            Err(CatalogError::UnsupportedSchema)
        ));
        let catalog = Catalog::open_existing(&root.0).unwrap();
        assert_eq!(catalog.pending().unwrap(), vec![operation.clone()]);
        assert_eq!(
            catalog.evidence(&operation, "p0").unwrap().as_deref(),
            Some("retained")
        );
        assert!(!catalog
            .step_pending(&operation, "generation-cutover")
            .unwrap());
        assert_eq!(
            catalog.db.query(
                "SELECT installation, active_manifest, sequence, launch_state FROM generation_selection",
                &[],
            ).unwrap(),
            vec![vec![Cell::Text("root-object".into()), Cell::Text(manifest), Cell::Integer(1), Cell::Text("pending".into())]]
        );
        catalog
            .db
            .query("UPDATE generation_selection SET sequence=2", &[])
            .unwrap();
        assert!(matches!(
            catalog.generation_selection("root-object"),
            Err(CatalogError::JournalConflict)
        ));
        drop(catalog);
        assert!(matches!(
            Catalog::open_existing(&root.0),
            Err(CatalogError::JournalConflict)
        ));
    }

    fn stage_proof(catalog: &Catalog, operation: &Operation, manifest: &str) {
        use crate::generation_journal::save;

        let binding = format!(
            "Yomikura/P1/stage/v1|{manifest}|{}|1|directory|draft",
            "d".repeat(64)
        );
        save(catalog, operation, "stage-binding", &binding).unwrap();
        save(catalog, operation, "stage-object", "file-object").unwrap();
        save(catalog, operation, "generation-root-object", "root-object").unwrap();
        save(catalog, operation, "generation-directory-binding", manifest).unwrap();
        for (step, value) in [
            ("generation-store-object", "store"),
            ("generation-directory-object", "directory"),
        ] {
            catalog.intent(operation, step).unwrap();
            save(catalog, operation, step, value).unwrap();
            catalog.mark_verified(operation, step).unwrap();
        }
    }

    fn verify_shell(catalog: &Catalog, operation: &Operation) {
        catalog.intent(operation, "verified-shell").unwrap();
        catalog.mark_verified(operation, "verified-shell").unwrap();
    }

    #[test]
    fn durable_launch_nonce_and_fallback_prevent_an_activation_loop() {
        const INSTALLATION: &str = "root-object";
        let root = Scratch::new();
        let catalog = Catalog::open(&root.0).unwrap();
        let first = "a".repeat(64);
        let second = "b".repeat(64);
        let nonce = "c".repeat(64);
        let op = catalog.begin(OperationKind::Install, "root").unwrap();
        for step in [
            "recovery-entry",
            "launcher-registration",
            "verified-generation",
            "quiesced",
            "trial-verified",
        ] {
            catalog.intent(&op, step).unwrap();
            catalog.mark_verified(&op, step).unwrap();
        }
        stage_proof(&catalog, &op, &first);
        catalog
            .cutover_generations(&op, INSTALLATION, &first)
            .unwrap();
        let before_launch = catalog.generation_selection(INSTALLATION).unwrap().unwrap();
        assert!(matches!(
            catalog.begin_generation_launch(INSTALLATION, &before_launch, &nonce),
            Err(CatalogError::RecoveryRequired)
        ));
        assert!(matches!(
            catalog.finish(&op, Outcome::Complete),
            Err(CatalogError::RecoveryRequired)
        ));
        verify_shell(&catalog, &op);
        catalog.finish(&op, Outcome::Complete).unwrap();
        catalog
            .begin_generation_launch(INSTALLATION, &before_launch, &nonce)
            .unwrap();
        drop(catalog);

        let catalog = Catalog::open_existing(&root.0).unwrap();
        let launched = catalog.generation_selection(INSTALLATION).unwrap().unwrap();
        assert!(matches!(
            catalog.begin_generation_launch(INSTALLATION, &launched, &nonce),
            Err(CatalogError::InvalidRequest)
        ));
        assert!(matches!(
            catalog.record_generation_health(INSTALLATION, &launched, &second, true),
            Err(CatalogError::InvalidRequest)
        ));
        catalog
            .record_generation_health(INSTALLATION, &launched, &nonce, true)
            .unwrap();
        let healthy = catalog.generation_selection(INSTALLATION).unwrap().unwrap();
        let op = catalog.begin(OperationKind::Update, "root").unwrap();
        for step in ["verified-generation", "quiesced", "trial-verified"] {
            catalog.intent(&op, step).unwrap();
            catalog.mark_verified(&op, step).unwrap();
        }
        stage_proof(&catalog, &op, &second);
        catalog.intent(&op, "verified-shell").unwrap();
        assert!(matches!(
            catalog.mark_verified(&op, "verified-shell"),
            Err(CatalogError::RecoveryRequired)
        ));
        assert!(matches!(
            catalog.finish(&op, Outcome::Complete),
            Err(CatalogError::RecoveryRequired)
        ));
        assert!(matches!(
            catalog.activate_generation(&op, INSTALLATION, &launched, &second),
            Err(CatalogError::InvalidRequest)
        ));
        catalog
            .activate_generation(&op, INSTALLATION, &healthy, &second)
            .unwrap();
        verify_shell(&catalog, &op);
        catalog.finish(&op, Outcome::Complete).unwrap();
        let candidate = catalog.generation_selection(INSTALLATION).unwrap().unwrap();
        assert_eq!(candidate.previous.as_deref(), Some(first.as_str()));
        assert_eq!(candidate.sequence, 2);
        catalog
            .begin_generation_launch(INSTALLATION, &candidate, &nonce)
            .unwrap();
        let failed = catalog.generation_selection(INSTALLATION).unwrap().unwrap();

        assert!(matches!(
            catalog.begin(OperationKind::Uninstall, "root"),
            Err(CatalogError::RecoveryRequired)
        ));
        let rollback = catalog
            .begin_generation_fallback(INSTALLATION, &failed)
            .unwrap();
        for step in ["rollback-compatible", "quiesced"] {
            catalog.intent(&rollback, step).unwrap();
            catalog.mark_verified(&rollback, step).unwrap();
        }
        catalog
            .fallback_generation(&rollback, INSTALLATION, &failed)
            .unwrap();
        drop(catalog);
        let catalog = Catalog::open_existing(&root.0).unwrap();
        assert!(matches!(
            catalog.fallback_generation(&rollback, INSTALLATION, &failed),
            Err(CatalogError::RecoveryRequired)
        ));
        assert!(matches!(
            catalog.finish(&rollback, Outcome::RolledBack),
            Err(CatalogError::RecoveryRequired)
        ));
        verify_shell(&catalog, &rollback);
        catalog.finish(&rollback, Outcome::RolledBack).unwrap();
        let restored = catalog.generation_selection(INSTALLATION).unwrap().unwrap();
        assert_eq!(restored.active, first);
        assert_eq!(restored.sequence, 3);
        assert_eq!(restored.previous, None);
        catalog
            .begin_generation_launch(INSTALLATION, &restored, &nonce)
            .unwrap();
        let restored = catalog.generation_selection(INSTALLATION).unwrap().unwrap();
        catalog
            .record_generation_health(INSTALLATION, &restored, &nonce, true)
            .unwrap();
        let restored = catalog.generation_selection(INSTALLATION).unwrap().unwrap();
        let repeat = catalog.begin(OperationKind::Update, "root").unwrap();
        for step in ["verified-generation", "quiesced", "trial-verified"] {
            catalog.intent(&repeat, step).unwrap();
            catalog.mark_verified(&repeat, step).unwrap();
        }
        stage_proof(&catalog, &repeat, &second);
        assert!(matches!(
            catalog.activate_generation(&repeat, INSTALLATION, &restored, &second),
            Err(CatalogError::RecoveryRequired)
        ));
        assert_eq!(
            catalog.generation_selection(INSTALLATION).unwrap(),
            Some(restored)
        );
    }

    #[test]
    fn durable_intent_resumes_idempotently_after_interruption() {
        let root = Scratch::new();
        let catalog = Catalog::open(&root.0).unwrap();
        let operation = catalog
            .begin_with_evidence(
                OperationKind::Update,
                "verified-root",
                &[("previous-app", "")],
            )
            .unwrap();
        assert!(matches!(Catalog::open(&root.0), Err(CatalogError::Busy)));
        assert!(catalog.intent(&operation, "replace-app").unwrap());
        drop(catalog);

        let catalog = Catalog::open(&root.0).unwrap();
        assert_eq!(catalog.pending().unwrap(), vec![operation.clone()]);
        assert_eq!(
            catalog
                .evidence(&operation, "previous-app")
                .unwrap()
                .as_deref(),
            Some("")
        );
        assert!(matches!(
            catalog.begin(OperationKind::Reset, "reset"),
            Err(CatalogError::RecoveryRequired)
        ));
        assert!(matches!(
            catalog.finish(&operation, Outcome::Complete),
            Err(CatalogError::JournalConflict)
        ));
        assert!(catalog.intent(&operation, "replace-app").unwrap());
        catalog.mark_verified(&operation, "replace-app").unwrap();
        catalog.mark_verified(&operation, "replace-app").unwrap();
        assert!(!catalog.intent(&operation, "replace-app").unwrap());
        catalog.finish(&operation, Outcome::Complete).unwrap();
        drop(catalog);

        let catalog = Catalog::open(&root.0).unwrap();
        assert!(catalog.pending().unwrap().is_empty());
        assert_eq!(
            catalog.latest_complete_install("verified-root").unwrap(),
            Some(operation)
        );
    }

    #[test]
    fn invalid_evidence_rolls_back_the_entire_begin() {
        let root = Scratch::new();
        let catalog = Catalog::open(&root.0).unwrap();
        let result = catalog.begin_with_evidence(
            OperationKind::Update,
            "target",
            &[("previous-app", "old"), ("previous-app", "substitution")],
        );
        assert!(matches!(result, Err(CatalogError::JournalConflict)));
        assert!(catalog.pending().unwrap().is_empty());
        assert!(catalog
            .db
            .query("SELECT * FROM operation_evidence", &[])
            .unwrap()
            .is_empty());
        let operation = catalog.begin(OperationKind::Install, "target").unwrap();
        catalog.finish(&operation, Outcome::RolledBack).unwrap();
    }

    #[test]
    fn legacy_records_are_only_discovery_observations() {
        let root = Scratch::new();
        let catalog = Catalog::open(&root.0).unwrap();
        let text = "E:\\External libraries\\Comics\nE:\\External libraries\\Comics\nC:\\\n";
        assert_eq!(catalog.record_legacy_observations(text).unwrap(), 2);
        assert_eq!(catalog.record_legacy_observations(text).unwrap(), 2);
        assert!(catalog.pending().unwrap().is_empty());
        assert!(catalog.latest_complete_install("C:\\").unwrap().is_none());
    }

    #[test]
    fn unexpected_database_schema_is_preserved_and_refused() {
        let root = Scratch::new();
        let path = root.0.join("catalog.sqlite3");
        let catalog = Catalog::open(&root.0).unwrap();
        catalog
            .db
            .query(
                "CREATE TRIGGER sqliteX BEFORE INSERT ON operations BEGIN SELECT 1; END",
                &[],
            )
            .unwrap();
        drop(catalog);
        let before = fs::read(&path).unwrap();
        assert!(matches!(
            Catalog::open(&root.0),
            Err(CatalogError::UnsupportedSchema)
        ));
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn altered_schema_version_requires_recovery() {
        let root = Scratch::new();
        let catalog = Catalog::open(&root.0).unwrap();
        catalog.db.query("PRAGMA user_version = 2", &[]).unwrap();
        drop(catalog);
        assert!(matches!(
            Catalog::open(&root.0),
            Err(CatalogError::UnsupportedSchema)
        ));
    }

    #[test]
    fn unavailable_directory_and_locked_database_do_not_initialize_a_new_catalog() {
        let root = Scratch::new();
        let missing = root.0.join("not-mounted");
        assert!(
            matches!(Catalog::open(&missing), Err(CatalogError::Io(error)) if error.kind() == io::ErrorKind::NotFound)
        );
        assert!(!missing.exists());
        let path = root.0.join("catalog.sqlite3");
        let held = OpenOptions::new()
            .write(true)
            .create_new(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        assert!(
            matches!(Catalog::open(&root.0), Err(CatalogError::Io(error)) if error.raw_os_error() == Some(32))
        );
        assert_eq!(held.metadata().unwrap().len(), 0);
    }

    #[test]
    fn hardlinked_catalog_or_rollback_journal_is_rejected() {
        for filename in [
            "catalog.sqlite3",
            "catalog.sqlite3-journal",
            "maintenance.lock",
        ] {
            let root = Scratch::new();
            let unrelated = root.0.join("fixture-user-file");
            fs::write(&unrelated, b"preserve me").unwrap();
            fs::hard_link(&unrelated, root.0.join(filename)).unwrap();
            assert!(matches!(
                Catalog::open(&root.0),
                Err(CatalogError::UnsafeStorage)
            ));
            assert_eq!(fs::read(&unrelated).unwrap(), b"preserve me");
        }
    }

    #[test]
    fn complete_uninstall_supersedes_an_install_receipt() {
        let root = Scratch::new();
        let catalog = Catalog::open(&root.0).unwrap();
        for kind in [
            OperationKind::Install,
            OperationKind::Reset,
            OperationKind::Uninstall,
        ] {
            let operation = catalog.begin(kind, "target").unwrap();
            assert!(catalog.intent(&operation, "verify").unwrap());
            catalog.mark_verified(&operation, "verify").unwrap();
            catalog.finish(&operation, Outcome::Complete).unwrap();
            assert_eq!(
                catalog.latest_complete_install("target").unwrap().is_some(),
                kind != OperationKind::Uninstall
            );
            assert_eq!(
                catalog.latest_complete_uninstall("target").unwrap(),
                (kind == OperationKind::Uninstall).then_some(operation)
            );
        }
    }
}
