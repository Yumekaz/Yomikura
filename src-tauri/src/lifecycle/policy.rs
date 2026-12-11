// Shared by the desktop host and the standalone installer, each using a subset.
#![allow(dead_code)]

/// The P0 installer has authority over its installed payload only.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Install,
    Update,
    Uninstall,
    WipeData,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Resource {
    PackageFile,
    PersistentData,
    ReaderDatabase,
    PersonalNotes,
    UserImport,
    Export,
    RecoveryBackup,
    DeviceDownloads,
    Cache,
    Unknown,
}

pub fn permits(action: Action, resource: Resource) -> bool {
    matches!(
        (action, resource),
        (
            Action::Install | Action::Update | Action::Uninstall,
            Resource::PackageFile
        )
    )
}

pub const WIPE_UNAVAILABLE: &str =
    "Permanent data removal is unavailable. Reset setup or preferences to keep your library, notes and downloads.";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_p0_action_authorizes_data_or_unknown_file_removal() {
        for action in [
            Action::Install,
            Action::Update,
            Action::Uninstall,
            Action::WipeData,
        ] {
            for resource in [
                Resource::PersistentData,
                Resource::ReaderDatabase,
                Resource::PersonalNotes,
                Resource::UserImport,
                Resource::Export,
                Resource::RecoveryBackup,
                Resource::DeviceDownloads,
                Resource::Cache,
                Resource::Unknown,
            ] {
                assert!(!permits(action, resource));
            }
        }
        assert!(!permits(Action::WipeData, Resource::PackageFile));
        assert!(permits(Action::Uninstall, Resource::PackageFile));
    }
}
