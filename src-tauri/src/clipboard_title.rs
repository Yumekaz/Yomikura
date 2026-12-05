use std::mem::size_of;
use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND};
use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard};
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

const UNICODE_TEXT: u32 = 13;
const MAX_TITLE_UNITS: usize = 500;

struct Clipboard;
impl Drop for Clipboard {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

struct LockedText(HGLOBAL);
impl Drop for LockedText {
    fn drop(&mut self) {
        let _ = unsafe { GlobalUnlock(self.0) };
    }
}

pub fn read_title() -> Option<String> {
    // The user selected a clipboard action. Read only the bounded Unicode text
    // while Windows owns both the open clipboard and the text allocation.
    unsafe {
        OpenClipboard(None::<HWND>).ok()?;
        let _clipboard = Clipboard;
        let HANDLE(data) = GetClipboardData(UNICODE_TEXT).ok()?;
        let handle = HGLOBAL(data);
        let size = (GlobalSize(handle) / size_of::<u16>()).min(MAX_TITLE_UNITS + 1);
        if size == 0 {
            return None;
        }
        let text = GlobalLock(handle).cast::<u16>();
        if text.is_null() {
            return None;
        }
        let _locked = LockedText(handle);
        let units = std::slice::from_raw_parts(text, size);
        let end = units.iter().position(|&unit| unit == 0)?;
        String::from_utf16(&units[..end]).ok()
    }
}
