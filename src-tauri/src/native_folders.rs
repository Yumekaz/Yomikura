use std::{os::windows::ffi::OsStrExt, path::Path};
use windows::core::{Interface, HRESULT, HSTRING};
use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IPersistFile,
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::{
    FileOpenDialog, FileSaveDialog, IFileOpenDialog, IFileSaveDialog, IShellLinkW, ShellLink,
    FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR, FOS_OVERWRITEPROMPT, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
};

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe {
            CoUninitialize();
        }
    }
}

pub(crate) fn save_book_shortcut(owner: isize, token: &str, title: &str) -> Result<bool, String> {
    let label: String = title
        .chars()
        .filter(|character| !character.is_control() && !"<>:\"/\\|?*".contains(*character))
        .take(80)
        .collect();
    let name = HSTRING::from(format!(
        "Yomikura - {}.lnk",
        label.trim().trim_end_matches('.')
    ));
    let target = std::env::current_exe().map_err(|error| error.to_string())?;
    let target = HSTRING::from_wide(&target.as_os_str().encode_wide().collect::<Vec<_>>());
    let arguments = HSTRING::from(format!("--open-book={token}"));

    unsafe {
        let save = || -> windows::core::Result<bool> {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let _apartment = Apartment;
            let dialog: IFileSaveDialog =
                CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
            dialog.SetOptions(
                dialog.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR | FOS_OVERWRITEPROMPT,
            )?;
            dialog.SetTitle(&HSTRING::from("Save Yomikura book shortcut"))?;
            dialog.SetDefaultExtension(&HSTRING::from("lnk"))?;
            dialog.SetFileName(&name)?;
            if let Err(error) = dialog.Show(Some(HWND(owner as *mut core::ffi::c_void))) {
                if error.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                    return Ok(false);
                }
                return Err(error);
            }
            let selected = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = selected.to_string();
            CoTaskMemFree(Some(selected.0.cast()));
            let path = path?;
            if !Path::new(&path)
                .extension()
                .is_some_and(|part| part.eq_ignore_ascii_case("lnk"))
            {
                return Err(windows::core::Error::new(
                    windows::Win32::Foundation::E_INVALIDARG,
                    "Choose a shortcut filename ending in .lnk.",
                ));
            }
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            link.SetPath(&target)?;
            link.SetArguments(&arguments)?;
            link.cast::<IPersistFile>()?
                .Save(&HSTRING::from(path), true)?;
            Ok(true)
        };
        save().map_err(|error| error.to_string())
    }
}

/** Run on the dialog worker. Its COM apartment and returned path allocation have one owner. */
pub(crate) fn choose(title: &str, owner: isize) -> Result<Option<String>, String> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|error| format!("The folder chooser could not start: {error}"))?;
        let _apartment = Apartment;
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
            .map_err(|error| error.to_string())?;
        dialog
            .SetOptions(
                dialog.GetOptions().map_err(|error| error.to_string())?
                    | FOS_PICKFOLDERS
                    | FOS_FORCEFILESYSTEM
                    | FOS_NOCHANGEDIR,
            )
            .map_err(|error| error.to_string())?;
        dialog
            .SetTitle(&HSTRING::from(title))
            .map_err(|error| error.to_string())?;
        if let Err(error) = dialog.Show(Some(HWND(owner as *mut core::ffi::c_void))) {
            if error.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                return Ok(None);
            }
            return Err(format!("The folder chooser could not open: {error}"));
        }
        let selected = dialog
            .GetResult()
            .map_err(|error| error.to_string())?
            .GetDisplayName(SIGDN_FILESYSPATH)
            .map_err(|error| error.to_string())?;
        let path = selected.to_string().map_err(|error| error.to_string());
        CoTaskMemFree(Some(selected.0.cast()));
        Ok(Some(path?))
    }
}
