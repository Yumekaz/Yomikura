#[cfg(target_os = "windows")]
const ES_CONTINUOUS: u32 = 0x8000_0000;
#[cfg(target_os = "windows")]
const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn SetThreadExecutionState(flags: u32) -> u32;
}

#[cfg(any(target_os = "windows", test))]
#[derive(Default)]
struct WakeLeases(std::collections::HashMap<String, (isize, std::time::Instant)>);
#[cfg(any(target_os = "windows", test))]
impl WakeLeases {
    fn update(&mut self, owner: String, window: Option<isize>, now: std::time::Instant) {
        if let Some(handle) = window {
            self.0.insert(owner, (handle, now));
        } else {
            self.0.remove(&owner);
        }
    }
    fn active(&mut self, now: std::time::Instant, visible: impl Fn(isize) -> bool) -> bool {
        self.0.retain(|_, (_, renewed)| {
            now.saturating_duration_since(*renewed) < std::time::Duration::from_secs(75)
        });
        self.0.values().any(|(handle, _)| visible(*handle))
    }
}

#[cfg(windows)]
fn is_reader_visible(handle: isize) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindowVisible};
    let window = HWND(handle as *mut core::ffi::c_void);
    // SAFETY: these APIs query a window handle and return false for invalid handles.
    unsafe { IsWindowVisible(window).as_bool() && !IsIconic(window).as_bool() }
}

/// Windows execution state belongs to the requesting thread. Keep one worker
/// for both acquire and release instead of depending on an invoke pool thread.
#[tauri::command]
pub fn set_reader_keep_awake(
    window: tauri::WebviewWindow,
    owner: String,
    enabled: bool,
) -> Result<(), String> {
    if owner.is_empty() || owner.len() > 128 {
        return Err("Invalid reader wake owner.".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::sync::{mpsc, OnceLock};
        let handle = if enabled {
            Some(window.hwnd().map_err(|error| error.to_string())?.0 as isize)
        } else {
            None
        };
        type Request = (String, Option<isize>, mpsc::SyncSender<Result<(), String>>);
        static WORKER: OnceLock<Result<mpsc::Sender<Request>, String>> = OnceLock::new();
        let worker = WORKER.get_or_init(|| {
            let (sender, receiver) = mpsc::channel::<Request>();
            std::thread::Builder::new()
                .name("yomikura-reader-wake".into())
                .spawn(move || {
                    let mut owners = WakeLeases::default();
                    let mut last_flags = 0;
                    loop {
                        // Windows can hide the WebView without a document visibility event.
                        let interval = if owners.0.is_empty() { 15 } else { 1 };
                        let request =
                            match receiver.recv_timeout(std::time::Duration::from_secs(interval)) {
                                Ok((owner, handle, reply)) => {
                                    owners.update(owner, handle, std::time::Instant::now());
                                    Some(reply)
                                }
                                Err(mpsc::RecvTimeoutError::Timeout) => None,
                                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                            };
                        let flags = ES_CONTINUOUS
                            | if owners.active(std::time::Instant::now(), is_reader_visible) {
                                ES_DISPLAY_REQUIRED
                            } else {
                                0
                            };
                        let applied = request.is_none() && flags == last_flags || {
                            // SAFETY: documented kernel32 call with constant flags,
                            // always on this owned worker. No pointers cross FFI.
                            unsafe { SetThreadExecutionState(flags) != 0 }
                        };
                        if applied {
                            last_flags = flags;
                        }
                        if let Some(reply) = request {
                            let _ = reply.send(if applied {
                                Ok(())
                            } else {
                                Err("Windows could not keep the screen awake.".into())
                            });
                        }
                    }
                    // SAFETY: clear only the execution state of this worker.
                    unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
                })
                .map_err(|error| format!("Reader wake worker could not start: {error}"))?;
            Ok(sender)
        });
        let worker = worker.as_ref().map_err(Clone::clone)?;
        let (reply, response) = mpsc::sync_channel(1);
        worker
            .send((owner, handle, reply))
            .map_err(|_| "Reader wake worker stopped.".to_string())?;
        response
            .recv_timeout(std::time::Duration::from_secs(2))
            .map_err(|_| "Reader wake request timed out.".to_string())?
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (enabled, owner, window);
        Err("Use the screen wake capability supplied by this system's WebView.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::WakeLeases;
    use std::time::{Duration, Instant};
    #[test]
    fn releasing_one_reader_keeps_another_readers_lease() {
        let now = Instant::now();
        let mut leases = WakeLeases::default();
        leases.update("first".into(), Some(1), now);
        leases.update("second".into(), Some(2), now);
        leases.update("first".into(), None, now);
        assert!(leases.active(now, |_| true));
        leases.update("second".into(), None, now);
        assert!(!leases.active(now, |_| true));
    }
    #[test]
    fn abandoned_readers_expire_but_recent_renewals_remain_active() {
        let now = Instant::now();
        let mut leases = WakeLeases::default();
        leases.update("abandoned".into(), Some(1), now);
        leases.update("active".into(), Some(2), now + Duration::from_secs(60));
        assert!(leases.active(now + Duration::from_secs(80), |_| true));
        leases.update("active".into(), None, now);
        assert!(!leases.active(now + Duration::from_secs(80), |_| true));
    }
    #[test]
    fn hidden_windows_pause_and_visible_windows_resume_the_same_lease() {
        let now = Instant::now();
        let mut leases = WakeLeases::default();
        leases.update("reader".into(), Some(42), now);
        assert!(!leases.active(now, |_| false));
        assert!(leases.active(now + Duration::from_secs(2), |window| window == 42));
    }
}
