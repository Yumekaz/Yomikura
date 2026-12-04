use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
pub(crate) fn system_java_candidates() -> impl Iterator<Item = PathBuf> {
    let home = std::env::var_os("JAVA_HOME");
    let path = std::env::var_os("PATH").unwrap_or_default();
    let mut candidates = Vec::new();
    if let Some(home) = home {
        candidates.push(PathBuf::from(home).join("bin"));
    }
    candidates.extend(std::env::split_paths(&path));
    candidates
        .into_iter()
        .filter(|directory| directory.is_absolute())
        .map(|directory| directory.join("java.exe"))
}

#[cfg(not(windows))]
pub(crate) fn system_java_candidates() -> impl Iterator<Item = PathBuf> {
    std::iter::once(PathBuf::from("java"))
}

#[cfg(windows)]
fn windows_java_machine(binary: &Path) -> Option<u16> {
    use std::fs::File;
    use std::io::{Read, Seek, SeekFrom};

    let mut file = File::open(binary).ok()?;
    let mut dos = [0; 64];
    file.read_exact(&mut dos).ok()?;
    if &dos[..2] != b"MZ" {
        return None;
    }
    let offset = u32::from_le_bytes(dos[60..64].try_into().ok()?);
    file.seek(SeekFrom::Start(u64::from(offset))).ok()?;
    let mut header = [0; 6];
    file.read_exact(&mut header).ok()?;
    if &header[..4] != b"PE\0\0" {
        return None;
    }
    Some(u16::from_le_bytes(header[4..6].try_into().ok()?))
}

fn java_version(output: &str) -> Option<[u32; 4]> {
    let version = output.lines().find_map(|line| {
        let line = line.trim_start();
        let remainder = line
            .strip_prefix("openjdk version \"")
            .or_else(|| line.strip_prefix("java version \""))?;
        remainder.split_once('"').map(|(value, _)| value)
    })?;
    let (numbers, build) = version.split_once('+').unwrap_or((version, ""));
    if numbers.contains('-')
        || build
            .split('-')
            .any(|part| part == "ea" || part == "internal")
    {
        return None;
    }
    let mut parsed = [0; 4];
    for (index, value) in numbers.split('.').enumerate() {
        *parsed.get_mut(index)? = value.parse().ok()?;
    }
    Some(parsed)
}

fn patched_java_version(output: &str) -> Option<[u32; 4]> {
    // Use the LTS lines with published patches for CVE-2026-114938.
    java_version(output).filter(|version| {
        (version[0] == 21 && *version >= [21, 0, 13, 1])
            || (version[0] == 25 && *version >= [25, 0, 5, 1])
    })
}

pub(crate) fn compatible_java(binary: &Path) -> bool {
    compatible_java_version(binary).is_some()
}

pub(crate) fn compatible_java_version(binary: &Path) -> Option<[u32; 4]> {
    #[cfg(windows)]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let machine = match std::env::consts::ARCH {
            "x86_64" => 0x8664,
            "aarch64" => 0xaa64,
            "x86" => 0x014c,
            _ => return None,
        };
        if windows_java_machine(binary) != Some(machine) {
            return None;
        }
        let mut command = Command::new(binary);
        command.creation_flags(0x08000000);
        command
    };
    #[cfg(not(windows))]
    let mut command = Command::new(binary);
    command.arg("-version");
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let version = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stderr),
        String::from_utf8_lossy(&output.stdout)
    );
    patched_java_version(&version)
}

pub(crate) fn extract_verified_java_archive(
    archive: &Path,
    destination: &Path,
) -> Result<(), String> {
    // The caller provides a checksum-verified archive and a fresh staging
    // folder. Windows ships bsdtar, which can unpack ZIP files directly.
    #[cfg(windows)]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let system = std::env::var_os("SystemRoot")
            .ok_or_else(|| "Windows system directory was not available.".to_string())?;
        let mut command = Command::new(Path::new(&system).join("System32").join("tar.exe"));
        command.creation_flags(0x08000000);
        command
    };
    #[cfg(not(windows))]
    let mut command = Command::new("tar");

    let output = command
        .arg("-xf")
        .arg(archive)
        .arg("-C")
        .arg(destination)
        .output()
        .map_err(|error| format!("Failed to start the Java archive extractor: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "Failed to extract verified JRE archive: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::patched_java_version;

    #[test]
    fn requires_a_patched_lts_runtime_for_the_managed_server() {
        for version in ["21.0.13.1", "21.0.14", "25.0.5.1", "25.0.5.1+2-LTS"] {
            assert!(
                patched_java_version(&format!("openjdk version \"{version}\"")).is_some(),
                "{version}"
            );
        }
        for version in [
            "1.8.0_202",
            "17.0.21.1",
            "21.0.12.1",
            "21.0.13",
            "25.0.5",
            "25.0.6-ea",
            "26",
            "25.invalid",
        ] {
            assert!(
                patched_java_version(&format!("java version \"{version}\"")).is_none(),
                "{version}"
            );
        }
        assert!(patched_java_version("not a Java runtime").is_none());
    }

    #[cfg(windows)]
    #[test]
    fn extracts_runtime_archive_with_literal_windows_paths() {
        let temp = std::env::temp_dir();
        let root = temp.join(format!(
            "yomikura-runtime's-$()-[probe]-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let archive = root.join("reading essentials [1].zip");
        std::fs::write(
            &archive,
            include_bytes!("../tests/fixtures/runtime-sample.zip"),
        )
        .unwrap();
        let destination = root.join("private runtime's [1]");
        std::fs::create_dir(&destination).unwrap();
        super::extract_verified_java_archive(&archive, &destination).unwrap();
        assert_eq!(
            std::fs::read_to_string(destination.join("runtime probe.txt")).unwrap(),
            "runtime extraction probe"
        );
        assert!(root.starts_with(&temp));
        std::fs::remove_dir_all(root).unwrap();
    }
}
