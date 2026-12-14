//! Read-only admission for a first P1 bridge from a public flat installation.

use super::{paths, windows, APP};
use std::fs::File;
use std::io;
use std::path::Path;

pub(super) const LEGACY_UNINSTALLER: &str = "uninstall.exe";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum LegacyRelease {
    Stable125,
    Preview126,
}

#[derive(Clone, Copy)]
struct ExpectedFile {
    size: u64,
    sha256: &'static str,
}

struct Package {
    release: LegacyRelease,
    version: &'static str,
    app: ExpectedFile,
    uninstaller: ExpectedFile,
}

// Identities extracted from the checksum-verified public x64 installers.
// The public prerelease and later local P0 builds have the same version label.
const PUBLIC_PACKAGES: [Package; 2] = [
    Package {
        release: LegacyRelease::Stable125,
        version: "1.0.25",
        app: ExpectedFile {
            size: 19_281_920,
            sha256: "f74a0f2e90aeeb61e9c80773b38b4603c9b9585ff49977b3d259b2713397fc4a",
        },
        uninstaller: ExpectedFile {
            size: 182_958,
            sha256: "d0ac0296a9a90332578c44a763561450ad0f28e8cc3a4f658e9bf433562e0bb8",
        },
    },
    Package {
        release: LegacyRelease::Preview126,
        version: "1.0.26",
        app: ExpectedFile {
            size: 19_283_968,
            sha256: "1a5deb3365ec9f7c438b09125f9a408a7a63cbdb60d4a5bdf9380d10e040afa7",
        },
        uninstaller: ExpectedFile {
            size: 179_286,
            sha256: "4ec77d997e2e8796faa1da141205fab48c7d38e89202ee410c5422e562b83c9c",
        },
    },
];

pub(super) fn is_public_uninstaller_digest(digest: &str) -> bool {
    PUBLIC_PACKAGES
        .iter()
        .any(|package| package.uninstaller.sha256 == digest)
}

/// The caller supplies exact per-user values and rejects competing installations
/// and unreadable or missing values before supplying this snapshot.
#[derive(Eq, PartialEq)]
pub(super) struct Registration {
    pub(super) display_name: String,
    pub(super) publisher: String,
    pub(super) version: String,
    pub(super) main_binary: String,
    pub(super) install_location: String,
    pub(super) display_icon: String,
    pub(super) uninstall_command: String,
    pub(super) vendor_install_location: String,
}

pub(super) struct VerifiedLegacy<'a> {
    pub(super) release: LegacyRelease,
    pub(super) root_identity: String,
    pub(super) app_identity: String,
    pub(super) uninstaller_identity: String,
    _root: &'a paths::Directory,
    _app: File,
    _uninstaller: File,
}

fn rejected(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, message)
}

fn quote(path: &Path) -> String {
    format!(r#""{}""#, path.display())
}

pub(super) fn verify_registration(
    root: &paths::Directory,
    registration: &Registration,
) -> io::Result<()> {
    let location = registration
        .install_location
        .strip_prefix('"')
        .and_then(|location| location.strip_suffix('"'))
        .ok_or_else(|| rejected("The legacy installation location is invalid."))?;
    let registered_path = Path::new(location);
    let icon = quote(&registered_path.join(APP));
    if registration.display_name != "Yomikura"
        || registration.publisher != "yomikura"
        || registration.main_binary != APP
        || registration.vendor_install_location != location
        || registration.display_icon != icon
        || registration.uninstall_command != quote(&registered_path.join(LEGACY_UNINSTALLER))
    {
        return Err(rejected("The public legacy registration does not match."));
    }
    if paths::Directory::open(registered_path)?.identity()? != root.identity()? {
        return Err(rejected(
            "The legacy registration points to a different installation.",
        ));
    }
    Ok(())
}

fn verify_file(
    root: &paths::Directory,
    leaf: &str,
    expected: ExpectedFile,
) -> io::Result<(File, String)> {
    let mut file = root.open_file(leaf)?;
    if file.metadata()?.len() != expected.size || windows::sha256(&mut file)? != expected.sha256 {
        return Err(rejected(
            "An installed legacy file differs from the public package.",
        ));
    }
    let identity = paths::file_identity(&file)?;
    Ok((file, identity))
}

/// File pins prevent mutation during inspection. The coordinator must provide
/// launch admission and idle proof, and revalidate the identities at cutover.
pub(super) fn verify(
    root: &paths::Directory,
    mut read_registration: impl FnMut() -> io::Result<Registration>,
) -> io::Result<VerifiedLegacy<'_>> {
    let registration = read_registration()?;
    let package = PUBLIC_PACKAGES
        .iter()
        .find(|package| package.version == registration.version)
        .ok_or_else(|| rejected("This legacy Yomikura version is not approved for the bridge."))?;
    verify_installation(root, registration, package, read_registration)
}

fn verify_installation<'a>(
    root: &'a paths::Directory,
    registration: Registration,
    package: &Package,
    mut read_registration: impl FnMut() -> io::Result<Registration>,
) -> io::Result<VerifiedLegacy<'a>> {
    verify_registration(root, &registration)?;
    let (app, app_identity) = verify_file(root, APP, package.app)?;
    let (uninstaller, uninstaller_identity) =
        verify_file(root, LEGACY_UNINSTALLER, package.uninstaller)?;
    if read_registration()? != registration {
        return Err(rejected(
            "The legacy registration changed during verification.",
        ));
    }
    Ok(VerifiedLegacy {
        release: package.release,
        root_identity: root.identity()?,
        app_identity,
        uninstaller_identity,
        _root: root,
        _app: app,
        _uninstaller: uninstaller,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, OpenOptions};
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> io::Result<Self> {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let path = std::env::var_os("YOMIKURA_TEST_PATH_ROOT")
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join(format!(
                    "yomikura-legacy bridge-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
            fs::create_dir(&path)?;
            Ok(Self(path))
        }

        fn registration(&self, version: &str) -> Registration {
            Registration {
                display_name: "Yomikura".into(),
                publisher: "yomikura".into(),
                version: version.into(),
                main_binary: APP.into(),
                install_location: quote(&self.0),
                display_icon: quote(&self.0.join(APP)),
                uninstall_command: quote(&self.0.join(LEGACY_UNINSTALLER)),
                vendor_install_location: self.0.display().to_string(),
            }
        }

        fn seed(&self) -> io::Result<Package> {
            fs::write(self.0.join(APP), b"app")?;
            fs::write(self.0.join(LEGACY_UNINSTALLER), b"uninstaller")?;
            Ok(Package {
                release: LegacyRelease::Stable125,
                version: "1.0.25",
                app: ExpectedFile {
                    size: 3,
                    sha256: "a172cedcae47474b615c54d510a5d84a8dea3032e958587430b413538be3f333",
                },
                uninstaller: ExpectedFile {
                    size: 11,
                    sha256: "b6f64912ce5310039e451084901dd4c4e055b3559304800136fb4de5965225b8",
                },
            })
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for leaf in [APP, LEGACY_UNINSTALLER] {
                let _ = fs::remove_file(self.0.join(leaf));
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn version_label_never_admits_other_bytes() -> io::Result<()> {
        let fixture = Fixture::new()?;
        fixture.seed()?;
        let root = paths::Directory::open(&fixture.0)?;
        for version in ["1.0.25", "1.0.26", "1.0.26-preview", "1.0.27"] {
            assert!(verify(&root, || Ok(fixture.registration(version))).is_err());
        }
        Ok(())
    }

    #[test]
    fn rejects_foreign_registration_and_uninstaller_arguments() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let other = Fixture::new()?;
        let root = paths::Directory::open(&fixture.0)?;
        let mut registration = fixture.registration("1.0.25");
        verify_registration(&root, &registration)?;
        registration.uninstall_command.push_str(" /S");
        assert!(verify_registration(&root, &registration).is_err());
        assert!(verify_registration(&root, &other.registration("1.0.25")).is_err());
        let mut registration = fixture.registration("1.0.26");
        registration.vendor_install_location = other.0.display().to_string();
        assert!(verify_registration(&root, &registration).is_err());
        Ok(())
    }

    #[test]
    fn requires_both_package_files_and_pins_their_identities() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let package = fixture.seed()?;
        let root = paths::Directory::open(&fixture.0)?;
        let registration = || fixture.registration(package.version);
        let uninstaller = fixture.0.join(LEGACY_UNINSTALLER);
        let check = || verify_installation(&root, registration(), &package, || Ok(registration()));
        let verified = check()?;
        assert_eq!(verified.release, LegacyRelease::Stable125);
        assert_eq!(verified.root_identity, root.identity()?);
        assert_ne!(verified.app_identity, verified.uninstaller_identity);
        for leaf in [APP, LEGACY_UNINSTALLER] {
            assert!(OpenOptions::new()
                .write(true)
                .open(fixture.0.join(leaf))
                .is_err());
        }
        drop(verified);

        fs::write(&uninstaller, b"uninstalleR")?;
        assert!(check().is_err());
        fs::remove_file(&uninstaller)?;
        assert!(matches!(check(), Err(error) if error.kind() == io::ErrorKind::NotFound));
        assert!(!uninstaller.exists());
        assert_eq!(fs::read(fixture.0.join(APP))?, b"app");
        Ok(())
    }

    #[test]
    fn refuses_a_registration_change_after_pinning_files() -> io::Result<()> {
        let fixture = Fixture::new()?;
        let package = fixture.seed()?;
        let root = paths::Directory::open(&fixture.0)?;
        let result = verify_installation(
            &root,
            fixture.registration(package.version),
            &package,
            || {
                let mut changed = fixture.registration(package.version);
                changed.display_icon.push_str(",0");
                Ok(changed)
            },
        );
        assert!(result.is_err());
        assert_eq!(fs::read(fixture.0.join(APP))?, b"app");
        assert_eq!(
            fs::read(fixture.0.join(LEGACY_UNINSTALLER))?,
            b"uninstaller"
        );
        Ok(())
    }
}
