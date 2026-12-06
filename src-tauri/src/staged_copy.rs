use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

/// A sibling draft keeps an interrupted copy out of the Local library and out
/// of the reader's exported files. Drop only removes the draft we created.
pub(crate) struct StagedCopy(PathBuf);

impl StagedCopy {
    pub(crate) fn create(folder: &Path) -> io::Result<(Self, File)> {
        let path = folder.join(format!(".yomikura-copy-{}.pending", uuid::Uuid::new_v4()));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?;
        Ok((Self(path), file))
    }

    pub(crate) fn from_bytes(folder: &Path, bytes: &[u8]) -> io::Result<Self> {
        let (staged, mut file) = Self::create(folder)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        verify_bytes(staged.open()?, bytes)?;
        Ok(staged)
    }

    pub(crate) fn open(&self) -> io::Result<File> {
        File::open(&self.0)
    }

    pub(crate) fn publish(&self, destination: &Path) -> io::Result<()> {
        publish_file(&self.0, destination)
    }
}

impl Drop for StagedCopy {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

pub(crate) fn verify_bytes(mut reader: impl Read, expected: &[u8]) -> io::Result<()> {
    let mut buffer = [0; 32 * 1024];
    for chunk in expected.chunks(buffer.len()) {
        let read = &mut buffer[..chunk.len()];
        reader.read_exact(read)?;
        if &*read != chunk {
            return Err(io::Error::other("The copy did not match the original."));
        }
    }
    if reader.read(&mut buffer[..1])? != 0 {
        return Err(io::Error::other("The copy has unexpected extra bytes."));
    }
    Ok(())
}

#[cfg(windows)]
fn publish_file(temporary: &Path, destination: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileW(temporary: *const u16, destination: *const u16) -> i32;
    }
    let temporary: Vec<_> = temporary.as_os_str().encode_wide().chain([0]).collect();
    let destination: Vec<_> = destination.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: both names are owned, NUL-terminated buffers. MoveFileW refuses
    // an existing target and only renames within the destination directory.
    if unsafe { MoveFileW(temporary.as_ptr(), destination.as_ptr()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn publish_file(temporary: &Path, destination: &Path) -> io::Result<()> {
    fs::hard_link(temporary, destination)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_interrupted_copy_can_be_retried_without_replacing_originals() {
        let folder = std::env::temp_dir().join(format!("yomi-copy-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&folder).unwrap();
        let original = folder.join("Chapter 1.cbz");
        fs::write(&original, b"original").unwrap();
        let next = folder.join("Chapter 2.cbz");
        {
            let (staged, mut file) = StagedCopy::create(&folder).unwrap();
            file.write_all(b"first part").unwrap();
            file.sync_all().unwrap();
            assert!(verify_bytes(staged.open().unwrap(), b"first part and last part").is_err());
            assert!(!next.exists());
        }
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        {
            let staged = StagedCopy::from_bytes(&folder, b"first part and last part").unwrap();
            assert_eq!(
                staged.publish(&original).unwrap_err().kind(),
                io::ErrorKind::AlreadyExists
            );
            staged.publish(&next).unwrap();
        }
        assert_eq!(fs::read(&original).unwrap(), b"original");
        assert_eq!(fs::read(&next).unwrap(), b"first part and last part");
        fs::remove_file(original).unwrap();
        fs::remove_file(next).unwrap();
        fs::remove_dir(folder).unwrap();
    }
}
