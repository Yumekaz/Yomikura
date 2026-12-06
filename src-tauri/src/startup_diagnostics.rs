use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const FILE: &str = "suwayomi-startup.json";
const MAX_BYTES: u64 = 8192;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Outcome {
    Starting,
    Ready,
    Cancelled,
    LaunchFailed,
    EarlyExit,
    MonitorFailed,
    PortTimeout,
    HealthCheckFailed,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Attempt {
    id: String,
    started_at: u64,
    elapsed_ms: u64,
    runtime: String,
    java: [u32; 4],
    port: u16,
    outcome: Outcome,
    exit_code: Option<i32>,
}

impl Attempt {
    pub(super) fn new(runtime: &str, java: [u32; 4], port: u16) -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            started_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
            elapsed_ms: 0,
            runtime: runtime.into(),
            java,
            port,
            outcome: Outcome::Starting,
            exit_code: None,
        }
    }

    pub(super) fn finish(&mut self, started: Instant, outcome: Outcome, exit_code: Option<i32>) {
        self.elapsed_ms = started.elapsed().as_millis() as u64;
        self.outcome = outcome;
        self.exit_code = exit_code;
    }

    pub(super) fn save(&self, root: &Path) -> Result<(), String> {
        let mut records = read(root);
        records.retain(|record| record.id != self.id);
        let path = root.join(FILE);
        let temporary = root.join(format!(".yomikura-startup-{}.tmp", uuid::Uuid::new_v4()));
        let data = serde_json::to_vec(
            &std::iter::once(self)
                .chain(records.iter().take(1))
                .collect::<Vec<_>>(),
        )
        .map_err(|error| error.to_string())?;
        let write = (|| -> std::io::Result<()> {
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temporary)?;
            file.write_all(&data)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&temporary, &path)
        })();
        if write.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        write.map_err(|error| error.to_string())
    }
}

pub(super) fn read(root: &Path) -> Vec<Attempt> {
    let path = root.join(FILE);
    if !fs::symlink_metadata(&path)
        .is_ok_and(|meta| meta.file_type().is_file() && meta.len() <= MAX_BYTES)
    {
        return Vec::new();
    }
    let mut bytes = Vec::new();
    if File::open(path)
        .and_then(|file| file.take(MAX_BYTES).read_to_end(&mut bytes))
        .is_err()
    {
        return Vec::new();
    }
    let mut records: Vec<Attempt> = serde_json::from_slice(&bytes).unwrap_or_default();
    records.truncate(2);
    records
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retry_preserves_one_failed_attempt_and_replaces_its_own_starting_receipt() {
        let root = std::env::temp_dir().join(format!("yomi-startup-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let oldest = Attempt::new("test.jar", [21, 0, 13, 1], 4567);
        oldest.save(&root).unwrap();
        let mut failed = Attempt::new("test.jar", [21, 0, 13, 1], 4568);
        failed.finish(Instant::now(), Outcome::EarlyExit, Some(42));
        failed.save(&root).unwrap();
        let mut current = Attempt::new("test.jar", [21, 0, 13, 1], 4569);
        current.save(&root).unwrap();
        current.finish(Instant::now(), Outcome::Ready, None);
        current.save(&root).unwrap();
        let records = read(&root);
        assert_eq!(records.len(), 2);
        assert!(matches!(records[0].outcome, Outcome::Ready));
        assert!(matches!(records[1].outcome, Outcome::EarlyExit));
        assert_eq!(records[1].port, 4568);
        assert_eq!(records[1].exit_code, Some(42));
        fs::remove_file(root.join(FILE)).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
