use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::menu::{MenuBuilder, MenuItem};
use tauri::path::BaseDirectory;
use tauri::tray::TrayIconBuilder;
use tauri::webview::PageLoadEvent;
use tauri::Emitter;
use tauri::WindowEvent;
use tauri::{Manager, State};
mod desktop_lock;
mod desktop_preferences;
mod external_links;
mod local_import;
#[cfg(target_os = "windows")]
mod native_folders;
mod reader_exports;
mod reader_platform;
mod remote_auth;
mod runtime_setup;
mod window_layout;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadedPage {
    bytes: Vec<u8>,
    content_type: String,
}

struct BackendState {
    backend: Arc<Mutex<Option<RunningBackend>>>,
    verified_jar: Mutex<Option<VerifiedJar>>,
}

#[derive(Clone)]
struct VerifiedJar {
    path: std::path::PathBuf,
    len: u64,
    modified: Option<std::time::SystemTime>,
}

struct RunningBackend {
    child: Child,
    port: u16,
    data_path: std::path::PathBuf,
    canonical_data_path: std::path::PathBuf,
}

// The Windows updater clears Tauri resources and exits without a RunEvent::Exit.
// Keep an exit guard in that table so the managed child releases its database
// before the updated app opens the same library.
#[cfg(windows)]
struct ManagedBackendExit {
    backend: Arc<Mutex<Option<RunningBackend>>>,
    pid_file: Option<std::path::PathBuf>,
}

#[cfg(windows)]
impl tauri::Resource for ManagedBackendExit {}

#[cfg(windows)]
impl Drop for ManagedBackendExit {
    fn drop(&mut self) {
        let mut state = self.backend.lock().unwrap_or_else(|err| err.into_inner());
        if let Some(mut running) = state.take() {
            let _ = running.child.kill();
            let _ = running.child.wait();
            if let Some(path) = &self.pid_file {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

const SUWAYOMI_JAR_NAME: &str = "Suwayomi-Server-v2.4.2373.jar";
const SUWAYOMI_JAR_URL: &str =
    "https://github.com/Suwayomi/Suwayomi-Server/releases/download/v2.4.2373/Suwayomi-Server-v2.4.2373.jar";
const SUWAYOMI_JAR_MIN_BYTES: u64 = 50_000_000;
const SUWAYOMI_JAR_SHA256: &str =
    "dd05d523cc785b7acf90c9feac0bc84c53d5fb3af5ab2a33653646e2076e5217";
const MANAGED_STORAGE_MARKER: &str = ".yomikura-managed-storage";
const MANAGED_STORAGE_MARKER_CONTENT: &str = "YOMIKURA_MANAGED_STORAGE_V1";
const MANAGED_STORAGE_RECORD: &str = "managed-storage-path.txt";
const BACKEND_PID_RECORD: &str = "backend.pid";
const PATCHED_JRE_DIR: &str = "jre-21.0.13.1";
static JRE_INSTALL_LOCK: Mutex<()> = Mutex::new(());
const MAX_PAGE_DOWNLOAD_BYTES: u64 = 32 * 1024 * 1024;

fn ci_smoke_autostart_enabled() -> bool {
    std::env::var("CI").is_ok_and(|value| value.eq_ignore_ascii_case("true"))
        && std::env::var_os("YOMIKURA_SMOKE_AUTOSTART_DATA_PATH").is_some()
}

#[tauri::command]
async fn fetch_local_page(url: String, server_base_url: String) -> Result<DownloadedPage, String> {
    let requested =
        reqwest::Url::parse(&url).map_err(|_| "The requested page URL is invalid.".to_string())?;
    let server = reqwest::Url::parse(&server_base_url)
        .map_err(|_| "The configured Suwayomi server URL is invalid.".to_string())?;

    if !matches!(requested.scheme(), "http" | "https")
        || !requested.username().is_empty()
        || requested.password().is_some()
        || requested.origin() != server.origin()
    {
        return Err(
            "Offline pages may only be fetched from the configured Suwayomi server.".to_string(),
        );
    }

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|err| format!("Could not initialize the local page client: {err}"))?;
    let response = client
        .get(requested)
        .send()
        .await
        .map_err(|err| format!("Could not fetch the page from Suwayomi: {err}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Suwayomi returned HTTP {} while fetching a page.",
            response.status()
        ));
    }
    if response
        .content_length()
        .is_some_and(|size| size > MAX_PAGE_DOWNLOAD_BYTES)
    {
        return Err("A page exceeds Yomikura's 32 MB safety limit.".to_string());
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_string();
    let bytes = response
        .bytes()
        .await
        .map_err(|err| format!("Could not read the downloaded page: {err}"))?;
    if bytes.len() as u64 > MAX_PAGE_DOWNLOAD_BYTES {
        return Err("A page exceeds Yomikura's 32 MB safety limit.".to_string());
    }
    Ok(DownloadedPage {
        bytes: bytes.to_vec(),
        content_type,
    })
}

fn backend_pid_path(app_handle: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join(BACKEND_PID_RECORD))
}

fn record_backend_pid(app_handle: &tauri::AppHandle, pid: u32) -> Result<(), String> {
    let path = backend_pid_path(app_handle)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, pid.to_string()).map_err(|e| e.to_string())
}

fn clear_backend_pid(app_handle: &tauri::AppHandle) {
    if let Ok(path) = backend_pid_path(app_handle) {
        let _ = std::fs::remove_file(path);
    }
}

fn jar_looks_valid(path: &std::path::Path) -> bool {
    let Ok(meta) = path.metadata() else {
        return false;
    };
    if meta.len() < SUWAYOMI_JAR_MIN_BYTES {
        return false;
    }

    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut header = [0u8; 4];
    std::io::Read::read_exact(&mut file, &mut header).is_ok()
        && header == [0x50, 0x4B, 0x03, 0x04]
        && sha256_file(path)
            .map(|hash| hash == SUWAYOMI_JAR_SHA256)
            .unwrap_or(false)
}

fn verified_jar(path: &std::path::Path) -> Option<VerifiedJar> {
    let metadata = path.metadata().ok()?;
    Some(VerifiedJar {
        path: path.to_path_buf(),
        len: metadata.len(),
        modified: metadata.modified().ok(),
    })
}

fn verified_jar_is_unchanged(verified: &VerifiedJar, expected_path: &std::path::Path) -> bool {
    if verified.path != expected_path {
        return false;
    }
    expected_path
        .metadata()
        .map(|metadata| {
            metadata.len() == verified.len && metadata.modified().ok() == verified.modified
        })
        .unwrap_or(false)
}

fn sha256_file(path: &std::path::Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;

    let file = std::fs::File::open(path)
        .map_err(|e| format!("Failed to open file for SHA-256 verification: {e}"))?;
    let mut reader = std::io::BufReader::with_capacity(1024 * 1024, file);
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; 1024 * 1024];
    loop {
        let bytes_read = reader
            .read(&mut buffer)
            .map_err(|e| format!("Failed to read file for SHA-256 verification: {e}"))?;
        if bytes_read == 0 {
            break;
        }
        hasher.update(&buffer[..bytes_read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn verify_sha256(path: &std::path::Path, expected: &str) -> Result<(), String> {
    let actual = sha256_file(path)?;
    if actual == expected {
        Ok(())
    } else {
        Err(format!(
            "Download integrity check failed. Expected {expected}, received {actual}."
        ))
    }
}

fn log_tail(path: &std::path::Path, max_lines: usize) -> String {
    std::fs::read_to_string(path)
        .map(|contents| {
            let lines: Vec<_> = contents.lines().collect();
            lines[lines.len().saturating_sub(max_lines)..].join("\n")
        })
        .unwrap_or_else(|_| "No backend log output was written.".to_string())
}

fn storage_marker_path(data_dir: &std::path::Path) -> std::path::PathBuf {
    data_dir.join(MANAGED_STORAGE_MARKER)
}

fn has_valid_storage_marker(data_dir: &std::path::Path) -> bool {
    std::fs::read_to_string(storage_marker_path(data_dir))
        .map(|content| content.trim() == MANAGED_STORAGE_MARKER_CONTENT)
        .unwrap_or(false)
}

fn is_legacy_yomikura_storage(data_dir: &std::path::Path) -> bool {
    data_dir.join("server.conf").is_file()
        && (data_dir.join("database.mv.db").is_file()
            || data_dir.join("database.mv.db.mv.db").is_file())
}

fn prepare_managed_storage(
    app_handle: &tauri::AppHandle,
    data_dir: &std::path::Path,
) -> Result<(), String> {
    if data_dir.exists() && !data_dir.is_dir() {
        return Err(format!(
            "Selected storage path is not a directory: {}",
            data_dir.display()
        ));
    }

    if data_dir.exists()
        && !has_valid_storage_marker(data_dir)
        && !is_legacy_yomikura_storage(data_dir)
    {
        let has_entries = std::fs::read_dir(data_dir)
            .map_err(|e| format!("Failed to inspect selected storage folder: {}", e))?
            .next()
            .is_some();
        if has_entries {
            return Err(
                "Selected storage folder is not empty. Choose an empty folder or an existing Yomikura storage folder."
                    .to_string(),
            );
        }
    }

    std::fs::create_dir_all(data_dir)
        .map_err(|e| format!("Failed to create storage directory: {}", e))?;

    let marker = storage_marker_path(data_dir);
    std::fs::write(&marker, MANAGED_STORAGE_MARKER_CONTENT)
        .map_err(|e| format!("Failed to mark Yomikura storage directory: {}", e))?;

    let config_dir = app_handle
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve app config directory: {}", e))?;
    std::fs::create_dir_all(&config_dir)
        .map_err(|e| format!("Failed to create app config directory: {}", e))?;
    let record_path = config_dir.join(MANAGED_STORAGE_RECORD);
    let existing_records = std::fs::read_to_string(&record_path).unwrap_or_default();
    let current_record = data_dir.to_string_lossy();
    if !existing_records.lines().any(|line| line == current_record) {
        let mut records = existing_records.trim_end().to_string();
        if !records.is_empty() {
            records.push('\n');
        }
        records.push_str(&current_record);
        std::fs::write(&record_path, records)
            .map_err(|e| format!("Failed to record Yomikura storage directory: {}", e))?;
    }

    Ok(())
}

fn disable_suwayomi_browser_autolaunch(data_dir: &std::path::Path) -> Result<(), String> {
    let config_path = data_dir.join("server.conf");
    if !config_path.exists() {
        return Ok(());
    }

    let current = std::fs::read_to_string(&config_path)
        .map_err(|e| format!("Failed to read Suwayomi settings: {e}"))?;
    let mut found = false;
    let mut changed = false;
    let mut lines = Vec::new();
    for line in current.lines() {
        if line
            .trim_start()
            .starts_with("server.initialOpenInBrowserEnabled")
        {
            found = true;
            if line.trim() != "server.initialOpenInBrowserEnabled = false" {
                lines.push("server.initialOpenInBrowserEnabled = false".to_string());
                changed = true;
            } else {
                lines.push(line.to_string());
            }
        } else {
            lines.push(line.to_string());
        }
    }
    if !found {
        lines.push("server.initialOpenInBrowserEnabled = false".to_string());
        changed = true;
    }
    if changed {
        std::fs::write(&config_path, format!("{}\n", lines.join("\n")))
            .map_err(|e| format!("Failed to disable Suwayomi browser auto-launch: {e}"))?;
    }
    Ok(())
}

fn download_file_with_curl(
    url: &str,
    dest: &std::path::Path,
    expected_sha256: &str,
) -> Result<(), String> {
    let part_path = dest.with_extension("part");
    if part_path.exists() {
        let _ = std::fs::remove_file(&part_path);
    }

    #[cfg(windows)]
    use std::os::windows::process::CommandExt;

    let mut cmd = Command::new("curl");
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000);
        cmd.arg("--ssl-no-revoke");
    }

    let output = cmd
        .arg("-fL")
        .arg("--retry")
        .arg("3")
        .arg("--connect-timeout")
        .arg("30")
        .arg("--max-time")
        .arg("1200")
        .arg("-A")
        .arg("Yomikura/1.0")
        .arg("-o")
        .arg(&part_path)
        .arg(url)
        .output()
        .map_err(|e| format!("Failed to run curl: {}", e))?;

    if !output.status.success() {
        let _ = std::fs::remove_file(&part_path);
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("curl download failed: {}", stderr.trim()));
    }

    if let Err(error) = verify_sha256(&part_path, expected_sha256) {
        let _ = std::fs::remove_file(&part_path);
        return Err(error);
    }

    if dest.exists() {
        let _ = std::fs::remove_file(dest);
    }

    std::fs::rename(&part_path, dest)
        .map_err(|e| format!("Failed to finalize verified download: {}", e))
}

fn resolve_jar_path(
    app_handle: &tauri::AppHandle,
    data_dir: &std::path::Path,
) -> Result<std::path::PathBuf, String> {
    let local_jar = data_dir.join(SUWAYOMI_JAR_NAME);
    if jar_looks_valid(&local_jar) {
        return Ok(local_jar);
    }
    if local_jar.exists() {
        let _ = std::fs::remove_file(&local_jar);
    }

    let bundled_jar = app_handle
        .path()
        .resolve(
            format!("../suwayomi-server/{}", SUWAYOMI_JAR_NAME),
            BaseDirectory::Resource,
        )
        .map_err(|e| format!("Failed to resolve bundled JAR: {}", e))?;

    if jar_looks_valid(&bundled_jar) {
        return Ok(bundled_jar);
    }

    Err(
        "Suwayomi server JAR not found. Download it on first launch or place it in your data folder."
            .to_string(),
    )
}

fn get_available_port(start_port: u16) -> u16 {
    let mut port = start_port;
    while port < 65535 {
        if std::net::TcpListener::bind(format!("127.0.0.1:{}", port)).is_ok() {
            return port;
        }
        port += 1;
    }
    start_port
}

#[tauri::command]
async fn select_directory(app_handle: tauri::AppHandle) -> Result<Option<String>, String> {
    let owner = folder_dialog_owner(&app_handle);
    tauri::async_runtime::spawn_blocking(move || {
        select_directory_sync("Choose your library folder", owner)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn folder_dialog_owner(_app: &tauri::AppHandle) -> isize {
    #[cfg(target_os = "windows")]
    {
        _app.get_webview_window("main")
            .and_then(|window| window.hwnd().ok())
            .map(|hwnd| hwnd.0 as isize)
            .unwrap_or(0)
    }
    #[cfg(not(target_os = "windows"))]
    {
        0
    }
}

fn select_directory_sync(_title: &str, _owner: isize) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        native_folders::choose(_title, _owner)
    }

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("osascript")
            .arg("-e")
            .arg("POSIX path of (choose folder with prompt \"Select Storage Folder\")")
            .output();

        match output {
            Ok(out) => {
                if out.status.success() {
                    let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    if path.is_empty() {
                        Ok(None)
                    } else {
                        Ok(Some(path))
                    }
                } else {
                    Ok(None)
                }
            }
            Err(_) => Ok(None),
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = Command::new("zenity")
            .arg("--file-selection")
            .arg("--directory")
            .arg("--title=Select Storage Folder")
            .output()
        {
            if out.status.success() {
                let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !path.is_empty() {
                    return Ok(Some(path));
                }
            }
        }
        Ok(None)
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    Ok(None)
}

fn find_java_binary(dir: &std::path::Path) -> Option<std::path::PathBuf> {
    if !dir.exists() || !dir.is_dir() {
        return None;
    }

    let target_name = if cfg!(windows) { "java.exe" } else { "java" };

    // Check the layouts produced by the pinned Temurin archives before doing
    // any recursive walk. In CI the JDK is exposed through a directory
    // junction; recursively traversing that junction can take minutes.
    let direct_candidate = dir.join("bin").join(target_name);
    if direct_candidate.is_file() {
        return Some(direct_candidate);
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let entry_path = entry.path();
            let child_candidate = entry_path.join("bin").join(target_name);
            if child_candidate.is_file() {
                return Some(child_candidate);
            }
            let macos_candidate = entry_path
                .join("Contents")
                .join("Home")
                .join("bin")
                .join(target_name);
            if macos_candidate.is_file() {
                return Some(macos_candidate);
            }
        }
    }

    let mut stack = vec![dir.to_path_buf()];
    while let Some(path) = stack.pop() {
        if let Ok(entries) = std::fs::read_dir(path) {
            for entry in entries.flatten() {
                let entry_path = entry.path();
                if entry_path.is_dir() {
                    stack.push(entry_path);
                } else if entry_path.is_file() {
                    if let Some(file_name) = entry_path.file_name() {
                        if file_name == target_name {
                            return Some(entry_path);
                        }
                    }
                }
            }
        }
    }
    None
}

#[tauri::command]
fn check_java_installed(data_path: Option<String>) -> bool {
    supported_backend_java(data_path.as_deref().map(std::path::Path::new)).is_some()
}

fn supported_backend_java(data_dir: Option<&std::path::Path>) -> Option<std::path::PathBuf> {
    if let Some(data_dir) = data_dir {
        for name in [PATCHED_JRE_DIR, "jre"] {
            if let Some(binary) = find_java_binary(&data_dir.join(name))
                .filter(|binary| runtime_setup::compatible_java(binary))
            {
                return Some(binary);
            }
        }
    }
    let java = std::path::PathBuf::from("java");
    runtime_setup::compatible_java(&java).then_some(java)
}

#[tauri::command]
async fn download_and_install_jre(
    app_handle: tauri::AppHandle,
    data_path: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        download_and_install_jre_sync(app_handle, data_path)
    })
    .await
    .map_err(|e| format!("JRE installation task failed: {}", e))?
}

fn download_and_install_jre_sync(
    app_handle: tauri::AppHandle,
    data_path: String,
) -> Result<(), String> {
    let (url, expected_sha256) = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => (
            "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip",
            "e15ee1e54a5a3b38027a09cedfa87bc3348d7dd3ce50866dd3d9671d7fffc6c1",
        ),
        ("linux", "x86_64") => (
            "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_linux_hotspot_21.0.13.1_2.tar.gz",
            "18f44fab9065217f3ba61d0eef8a7b5f3c3713aa7293001b0d4ac10ede3850f0",
        ),
        ("linux", "aarch64") => (
            "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_aarch64_linux_hotspot_21.0.13.1_2.tar.gz",
            "52bc58323d9266538a6361a3cf8365fc1186dd9510d7f33f623681c4aabb7e72",
        ),
        ("macos", "x86_64") => (
            "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_mac_hotspot_21.0.13.1_2.tar.gz",
            "10cee6ba4cd83fd4613a3f0bb3ef9dddd68c68d5f3ccfcc7e456707c9e1eafe0",
        ),
        ("macos", "aarch64") => (
            "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_aarch64_mac_hotspot_21.0.13.1_2.tar.gz",
            "848feb1906c7de79de4f8391636042193fbd46eff86e26299506c4656f62c260",
        ),
        (os, arch) => return Err(format!("No verified Java download is available for {os}/{arch}. Install Java 21.0.13.1 or 25.0.5.1 (or a newer patch in either series), then retry.")),
    };

    let data_dir = std::path::PathBuf::from(&data_path);
    prepare_managed_storage(&app_handle, &data_dir)?;
    disable_suwayomi_browser_autolaunch(&data_dir)?;

    let _install = JRE_INSTALL_LOCK.lock().map_err(|_| {
        "Java installation could not be resumed. Restart Yomikura and retry.".to_string()
    })?;
    let jre_dir = data_dir.join(PATCHED_JRE_DIR);
    if find_java_binary(&jre_dir).is_some_and(|binary| runtime_setup::compatible_java(&binary)) {
        return Ok(());
    }
    if jre_dir.exists() {
        return Err(format!("The patched Java folder is already present but unusable: {}. Move it aside and retry setup.", jre_dir.display()));
    }

    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let staging = data_dir.join(format!(
        "{PATCHED_JRE_DIR}-setup-{}-{timestamp}",
        std::process::id()
    ));
    std::fs::create_dir(&staging)
        .map_err(|e| format!("Failed to create Java setup folder: {e}"))?;

    let result = install_verified_jre(&staging, url, expected_sha256).and_then(|()| {
        std::fs::rename(&staging, &jre_dir)
            .map_err(|e| format!("Failed to activate verified Java runtime: {e}"))
    });
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&staging);
    }
    result
}

fn install_verified_jre(
    staging: &std::path::Path,
    url: &str,
    expected_sha256: &str,
) -> Result<(), String> {
    let archive_path = staging.join(if cfg!(windows) {
        "jre.zip"
    } else {
        "jre.tar.gz"
    });
    download_file_with_curl(url, &archive_path, expected_sha256)?;
    runtime_setup::extract_verified_java_archive(&archive_path, staging)?;
    let _ = std::fs::remove_file(&archive_path);

    if find_java_binary(staging).is_some_and(|binary| runtime_setup::compatible_java(&binary)) {
        Ok(())
    } else {
        Err("The verified Java archive did not contain a runnable Java binary.".to_string())
    }
}

#[tauri::command]
fn start_backend(
    app_handle: tauri::AppHandle,
    state: State<'_, BackendState>,
    data_path: String,
) -> Result<u16, String> {
    let data_dir = std::path::PathBuf::from(&data_path);
    let mut lock = state.backend.lock().unwrap();

    if let Some(existing) = lock.as_mut() {
        match existing.child.try_wait() {
            Ok(None) if existing.data_path == data_dir => return Ok(existing.port),
            Ok(None) => {
                return Err(format!(
                    "A local Suwayomi server is already running from '{}'. Stop it before changing the storage location.",
                    existing.data_path.display()
                ));
            }
            Ok(Some(_)) | Err(_) => {
                // The child has exited (or can no longer be queried), so it is safe to start a replacement.
                *lock = None;
            }
        }
    }
    drop(lock);

    prepare_managed_storage(&app_handle, &data_dir)?;
    let canonical_data_path = std::fs::canonicalize(&data_dir)
        .map_err(|error| format!("Failed to verify the managed library folder: {error}"))?;
    let local_jar = data_dir.join(SUWAYOMI_JAR_NAME);
    let jar_path = state
        .verified_jar
        .lock()
        .unwrap()
        .as_ref()
        .filter(|verified| verified_jar_is_unchanged(verified, &local_jar))
        .map(|verified| verified.path.clone())
        .map(Ok)
        .unwrap_or_else(|| resolve_jar_path(&app_handle, &data_dir))?;

    let port = get_available_port(4567);

    let log_path = data_dir.join("suwayomi.log");
    let log_file = std::fs::File::create(&log_path)
        .map_err(|e| format!("Failed to create log file: {}", e))?;

    #[cfg(windows)]
    use std::os::windows::process::CommandExt;

    let java_program = supported_backend_java(Some(&data_dir)).ok_or_else(|| {
        "A patched Java runtime is required to start the local library. Run library setup again to download it, or install an updated Java 21 or 25 runtime.".to_string()
    })?;

    let mut cmd = Command::new(java_program);
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
                                        // Java's bundled CA file does not include roots installed by Windows
                                        // security software, school/work proxies, or managed networks. Using
                                        // Windows-ROOT keeps Suwayomi HTTPS behavior aligned with the browser.
        cmd.arg("-Djavax.net.ssl.trustStoreType=Windows-ROOT");
    }

    cmd.arg(format!(
        "-Dsuwayomi.tachidesk.config.server.rootDir={}",
        data_dir.to_string_lossy()
    ))
    .arg(format!("-Dsuwayomi.tachidesk.config.server.port={}", port))
    .arg("-Dsuwayomi.tachidesk.config.server.ip=127.0.0.1")
    // Yomikura owns the reader experience. Do not open Suwayomi's fallback
    // WebUI in the user's browser each time the managed local engine starts.
    .arg("-Dsuwayomi.tachidesk.config.server.initialOpenInBrowserEnabled=false")
    // Yomikura supplies its own WebView UI. Suwayomi's optional KCEF provider
    // downloads a separate ~260 MB Chromium runtime on first launch and can
    // hold backend readiness behind that download. Sources which require an
    // interactive WebView are not supported by the local-engine integration.
    .arg("-Dsuwayomi.tachidesk.config.server.kcefEnabled=false")
    .arg("-jar")
    .arg(jar_path)
    .stdout(std::process::Stdio::from(log_file.try_clone().unwrap()))
    .stderr(std::process::Stdio::from(log_file));

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start Suwayomi process: {}", e))?;
    if let Err(err) = record_backend_pid(&app_handle, child.id()) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("Failed to record Suwayomi process: {}", err));
    }
    {
        let mut backend = state.backend.lock().unwrap();
        *backend = Some(RunningBackend {
            child,
            port,
            data_path: data_dir,
            canonical_data_path,
        });
    }

    let deadline = Instant::now() + Duration::from_secs(75);
    loop {
        let process_status = {
            let mut backend = state.backend.lock().unwrap();
            match backend.as_mut() {
                Some(running) => running.child.try_wait(),
                None => return Err("Suwayomi startup was cancelled.".to_string()),
            }
        };
        match process_status {
            Ok(Some(status)) => {
                *state.backend.lock().unwrap() = None;
                clear_backend_pid(&app_handle);
                return Err(format!(
                    "Suwayomi exited before it became ready ({status}).\n\nRecent log output:\n{}",
                    log_tail(&log_path, 18)
                ));
            }
            Err(err) => {
                clear_backend_pid(&app_handle);
                return Err(format!("Could not monitor Suwayomi startup: {err}"));
            }
            Ok(None) => {}
        }

        if std::net::TcpStream::connect_timeout(
            &std::net::SocketAddr::from(([127, 0, 0, 1], port)),
            Duration::from_millis(250),
        )
        .is_ok()
        {
            return Ok(port);
        }

        if Instant::now() >= deadline {
            if let Some(mut running) = state.backend.lock().unwrap().take() {
                let _ = running.child.kill();
                let _ = running.child.wait();
            }
            clear_backend_pid(&app_handle);
            return Err(format!(
                "Suwayomi did not open port {port} within 75 seconds.\n\nRecent log output:\n{}",
                log_tail(&log_path, 18)
            ));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

/// Prove which data directory belongs to the child Yomikura started.
#[tauri::command]
fn managed_backend_location(
    app_handle: tauri::AppHandle,
    state: State<'_, BackendState>,
    port: u16,
) -> Result<(String, bool), String> {
    let mut backend = state.backend.lock().map_err(|error| error.to_string())?;
    let running = backend
        .as_mut()
        .filter(|child| child.port == port)
        .ok_or("Yomikura does not own a local engine on this port.")?;
    if !matches!(running.child.try_wait(), Ok(None))
        || !has_valid_storage_marker(&running.data_path)
    {
        return Err("The managed library could not be verified.".to_string());
    }
    let root = std::fs::canonicalize(&running.data_path).map_err(|error| error.to_string())?;
    if root != running.canonical_data_path {
        return Err("The managed library folder changed after the engine started.".to_string());
    }
    let record = app_handle
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join(MANAGED_STORAGE_RECORD);
    let registered = std::fs::read_to_string(record).map_err(|error| error.to_string())?;
    let sole_registered_root = registered.lines().any(|line| !line.trim().is_empty())
        && registered
            .lines()
            .filter(|line| !line.trim().is_empty())
            .all(|line| {
                std::fs::canonicalize(line.trim())
                    .as_ref()
                    .is_ok_and(|path| path == &root)
            });
    let root = root
        .into_os_string()
        .into_string()
        .map_err(|_| "The managed library folder could not be represented.".to_string())?;
    Ok((root, sole_registered_root))
}

#[tauri::command]
fn stop_backend(
    app_handle: tauri::AppHandle,
    state: State<'_, BackendState>,
) -> Result<(), String> {
    // React may mount and clean up its startup effect more than once in a
    // headless WebView. During the installer smoke test, the native bootstrap
    // owns this backend; window shutdown still performs the real cleanup.
    if ci_smoke_autostart_enabled() {
        return Ok(());
    }
    let mut lock = state.backend.lock().unwrap();
    if let Some(mut backend) = lock.take() {
        if let Ok(None) = backend.child.try_wait() {
            backend
                .child
                .kill()
                .map_err(|e| format!("Failed to stop backend process: {}", e))?;
            let _ = backend.child.wait();
        }
    }
    clear_backend_pid(&app_handle);
    Ok(())
}

#[tauri::command]
fn get_backend_status(state: State<'_, BackendState>) -> String {
    let mut lock = state.backend.lock().unwrap();
    if let Some(ref mut backend) = *lock {
        match backend.child.try_wait() {
            Ok(None) => "running".to_string(),
            Ok(Some(status)) => {
                *lock = None;
                format!("exited: {}", status)
            }
            Err(_) => {
                *lock = None;
                "error".to_string()
            }
        }
    } else {
        "stopped".to_string()
    }
}

#[tauri::command]
fn owned_backend_port(state: State<'_, BackendState>) -> Result<Option<u16>, String> {
    let mut backend = state.backend.lock().map_err(|error| error.to_string())?;
    let Some(backend) = backend.as_mut() else {
        return Ok(None);
    };
    match backend.child.try_wait() {
        Ok(None) => Ok(Some(backend.port)),
        Ok(Some(_)) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn wipe_all_data(
    app_handle: tauri::AppHandle,
    state: State<'_, BackendState>,
) -> Result<(), String> {
    let mut lock = state.backend.lock().unwrap();
    if let Some(mut backend) = lock.take() {
        let _ = backend.child.kill();
        std::thread::sleep(std::time::Duration::from_millis(500));
    }

    let config_dir = app_handle
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?;
    let data_dir = app_handle
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?;

    if config_dir.exists() {
        std::fs::remove_dir_all(&config_dir).map_err(|e| e.to_string())?;
    }
    if data_dir.exists() {
        std::fs::remove_dir_all(&data_dir).map_err(|e| e.to_string())?;
    }

    app_handle.restart()
}

#[tauri::command]
async fn download_suwayomi_jar(
    app_handle: tauri::AppHandle,
    state: State<'_, BackendState>,
    data_path: String,
) -> Result<String, String> {
    let path = tauri::async_runtime::spawn_blocking(move || {
        download_suwayomi_jar_sync(app_handle, data_path)
    })
    .await
    .map_err(|e| format!("Suwayomi download task failed: {}", e))??;
    let fingerprint = verified_jar(std::path::Path::new(&path))
        .ok_or_else(|| "Verified Suwayomi JAR disappeared before startup.".to_string())?;
    *state.verified_jar.lock().unwrap() = Some(fingerprint);
    Ok(path)
}

fn download_suwayomi_jar_sync(
    app_handle: tauri::AppHandle,
    data_path: String,
) -> Result<String, String> {
    let data_dir = std::path::PathBuf::from(&data_path);
    prepare_managed_storage(&app_handle, &data_dir)?;

    let dest = data_dir.join(SUWAYOMI_JAR_NAME);
    if jar_looks_valid(&dest) {
        return Ok(dest.to_string_lossy().to_string());
    }
    if dest.exists() {
        let _ = std::fs::remove_file(&dest);
    }

    download_file_with_curl(SUWAYOMI_JAR_URL, &dest, SUWAYOMI_JAR_SHA256)?;

    Ok(dest.to_string_lossy().to_string())
}

fn start_ci_smoke_backend(app_handle: tauri::AppHandle, data_path: String) -> Result<u16, String> {
    let jar_path = download_suwayomi_jar_sync(app_handle.clone(), data_path.clone())?;
    let fingerprint = verified_jar(std::path::Path::new(&jar_path))
        .ok_or_else(|| "Verified Suwayomi JAR disappeared before startup.".to_string())?;
    let state: State<'_, BackendState> = app_handle.state();
    *state.verified_jar.lock().unwrap() = Some(fingerprint);
    start_backend(app_handle.clone(), state, data_path)
}

#[tauri::command]
fn get_portable_data_path() -> Result<String, String> {
    let exe =
        std::env::current_exe().map_err(|e| format!("Failed to resolve executable: {}", e))?;
    let parent = exe
        .parent()
        .ok_or_else(|| "Executable has no parent directory.".to_string())?;
    let portable = parent.join("YomikuraPortable");
    std::fs::create_dir_all(&portable)
        .map_err(|e| format!("Failed to create portable folder: {}", e))?;
    Ok(portable.to_string_lossy().replace('\\', "/"))
}

#[tauri::command]
fn open_logs_folder(data_path: String) -> Result<(), String> {
    let data_dir = std::path::PathBuf::from(&data_path);
    if !data_dir.exists() {
        return Err("Storage directory does not exist.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(data_dir)
            .spawn()
            .map_err(|e| format!("Failed to open directory: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(data_dir)
            .spawn()
            .map_err(|e| format!("Failed to open directory: {}", e))?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(data_dir)
            .spawn()
            .map_err(|e| format!("Failed to open directory: {}", e))?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder =
        tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    #[cfg(windows)]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("desktop-shell")
            .js_init_script(include_str!("desktop_shell.js"))
            .build(),
    );
    let app = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(BackendState {
            backend: Arc::new(Mutex::new(None)),
            verified_jar: Mutex::new(None),
        })
        .manage(desktop_preferences::DesktopState::default())
        .manage(remote_auth::RemoteLibraryAuth::default())
        .on_page_load(|webview, payload| {
            if webview.label() == "main" && payload.event() == PageLoadEvent::Started {
                webview
                    .state::<remote_auth::RemoteLibraryAuth>()
                    .clear_webview_sessions();
            }
        })
        .invoke_handler(tauri::generate_handler![
            desktop_preferences::get_desktop_preferences,
            desktop_preferences::set_desktop_preferences,
            desktop_preferences::unlock_reading_room,
            reader_platform::set_reader_keep_awake,
            external_links::open_source_website,
            reader_exports::get_reader_export_directory,
            reader_exports::select_reader_export_directory,
            reader_exports::save_reader_export,
            wipe_all_data,
            select_directory,
            check_java_installed,
            start_backend,
            managed_backend_location,
            stop_backend,
            get_backend_status,
            owned_backend_port,
            download_and_install_jre,
            download_suwayomi_jar,
            get_portable_data_path,
            open_logs_folder,
            fetch_local_page,
            remote_auth::sign_in_suwayomi,
            remote_auth::clear_suwayomi_session,
            remote_auth::request_suwayomi,
            local_import::get_local_import_target,
            local_import::import_local_archives
        ])
        .setup(|app| {
            #[cfg(windows)]
            app.resources_table().add(ManagedBackendExit {
                backend: Arc::clone(&app.state::<BackendState>().backend),
                pid_file: backend_pid_path(app.handle()).ok(),
            });
            desktop_preferences::initialize(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                if let Err(error) = window_layout::fit_initial_window(&window) {
                    eprintln!("Initial window could not be fitted to the display: {error}");
                }
            }
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        // Development logging must not make the desktop app depend on a
                        // writable per-user log directory. This is especially important
                        // when testing an installed build and a debug build side by side.
                        .targets([tauri_plugin_log::Target::new(
                            tauri_plugin_log::TargetKind::Stderr,
                        )])
                        .build(),
                )?;
            }

            // GitHub's Windows workers do not provide a reliable interactive
            // WebView session. Start the same verified native backend path
            // directly for the installed-app lifecycle test; browser journeys
            // remain covered separately by Playwright.
            if ci_smoke_autostart_enabled() {
                if let Ok(data_path) = std::env::var("YOMIKURA_SMOKE_AUTOSTART_DATA_PATH") {
                    let app_handle = app.handle().clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        if let Err(error) = start_ci_smoke_backend(app_handle, data_path.clone()) {
                            let _ = std::fs::write(
                                std::path::Path::new(&data_path)
                                    .join("yomikura-smoke-startup-error.log"),
                                error,
                            );
                        }
                    });
                }
            }

            // Set up System Tray Menu
            let show_i = MenuItem::with_id(app, "show", "Show Yomikura", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Yomikura", true, None::<&str>)?;

            let menu = MenuBuilder::new(app)
                .item(&show_i)
                .separator()
                .item(&quit_i)
                .build()?;

            app.on_menu_event(|app_handle, event| match event.id().as_ref() {
                "quit_menu" => {
                    let state: State<'_, BackendState> = app_handle.state();
                    let mut lock = state.backend.lock().unwrap();
                    if let Some(mut backend) = lock.take() {
                        let _ = backend.child.kill();
                    }
                    clear_backend_pid(app_handle);
                    app_handle.exit(0);
                }
                "check_updates" => {
                    if let Some(window) = app_handle.get_webview_window("main") {
                        let _ = window.emit("menu-check-updates", ());
                    }
                }
                _ => {}
            });

            if let Some(icon) = app.default_window_icon() {
                let _tray = TrayIconBuilder::new()
                    .icon(icon.clone())
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "show" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                        "quit" => {
                            let state: State<'_, BackendState> = app.state();
                            let mut lock = state.backend.lock().unwrap();
                            if let Some(mut backend) = lock.take() {
                                let _ = backend.child.kill();
                            }
                            clear_backend_pid(app);
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .build(app)?;
                app.state::<desktop_preferences::DesktopState>()
                    .tray_available
                    .store(true, std::sync::atomic::Ordering::Release);
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Focused(false) = event {
                desktop_preferences::lock_when_away(window);
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if desktop_preferences::keep_running(
                    &window
                        .app_handle()
                        .state::<desktop_preferences::DesktopState>(),
                ) {
                    api.prevent_close();
                    let _ = window.hide();
                    return;
                }
                let state: State<'_, BackendState> = window.app_handle().state();
                let mut lock = state.backend.lock().unwrap();
                if let Some(mut backend) = lock.take() {
                    let _ = backend.child.kill();
                    let _ = backend.child.wait();
                }
                clear_backend_pid(window.app_handle());
                window.app_handle().exit(0);
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            let state: State<'_, BackendState> = app_handle.state();
            let mut lock = state.backend.lock().unwrap();
            if let Some(mut backend) = lock.take() {
                let _ = backend.child.kill();
            }
            clear_backend_pid(app_handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{
        disable_suwayomi_browser_autolaunch, sha256_file, verified_jar, verified_jar_is_unchanged,
    };

    #[test]
    fn native_page_response_matches_the_frontend_contract() {
        let json = serde_json::to_value(super::DownloadedPage {
            bytes: vec![1, 2],
            content_type: "image/png".into(),
        })
        .unwrap();
        assert_eq!(json["contentType"], "image/png");
        assert!(json.get("content_type").is_none());
    }
    #[test]
    fn sha256_file_matches_known_digest() {
        let path = std::env::temp_dir().join(format!(
            "yomikura-sha256-{}-{}.txt",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock should be after Unix epoch")
                .as_nanos()
        ));
        std::fs::write(&path, b"abc").expect("test file should be writable");

        let digest = sha256_file(&path).expect("digest should be calculated");
        let _ = std::fs::remove_file(&path);

        assert_eq!(
            digest,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn verified_jar_fingerprint_rejects_a_changed_file() {
        let path = std::env::temp_dir().join(format!(
            "yomikura-verified-jar-{}-{}.jar",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock should be after Unix epoch")
                .as_nanos()
        ));
        std::fs::write(&path, b"first").expect("test file should be writable");
        let fingerprint = verified_jar(&path).expect("fingerprint should be captured");
        assert!(verified_jar_is_unchanged(&fingerprint, &path));

        std::fs::write(&path, b"changed-length").expect("test file should be replaceable");
        assert!(!verified_jar_is_unchanged(&fingerprint, &path));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn managed_suwayomi_config_never_auto_opens_a_browser() {
        let directory =
            std::env::temp_dir().join(format!("yomikura-browser-setting-{}", std::process::id()));
        std::fs::create_dir_all(&directory).expect("temporary config directory should be writable");
        let config = directory.join("server.conf");
        std::fs::write(
            &config,
            "server.initialOpenInBrowserEnabled = true # default: true ; Open client on startup\n",
        )
        .expect("test config should be writable");

        disable_suwayomi_browser_autolaunch(&directory).expect("managed setting should be updated");
        assert_eq!(
            std::fs::read_to_string(&config).expect("updated config should be readable"),
            "server.initialOpenInBrowserEnabled = false\n"
        );
        let _ = std::fs::remove_dir_all(directory);
    }
}
