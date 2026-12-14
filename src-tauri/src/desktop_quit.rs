//! A normal Quit waits for the device queue. Hiding in the tray never comes here.
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::{ipc::Channel, AppHandle, Manager, State, WebviewWindow};

#[derive(Default)]
pub(crate) struct QuitState(Mutex<Gate>);

#[derive(Debug, Clone, Copy, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Outcome {
    Ready,
    Busy,
    Failed,
}

#[derive(Default)]
struct Gate {
    client: Option<Channel<String>>,
    pending: Option<(String, mpsc::Sender<Outcome>)>,
    exiting: bool,
}

impl Gate {
    fn acknowledge(&self, ticket: &str, saved: Outcome) {
        if let Some((id, sender)) = &self.pending {
            if id == ticket {
                let _ = sender.send(saved);
            }
        }
    }

    // Page reload or another session invalidates even an already delivered reply.
    fn finish(&mut self, ticket: &str, exit: bool) -> bool {
        if self.pending.as_ref().is_some_and(|(id, _)| id == ticket) {
            self.pending = None;
            self.exiting = exit;
            return true;
        }
        false
    }
}

impl QuitState {
    pub fn clear_client(&self) {
        let mut gate = self.0.lock().unwrap();
        gate.client = None;
        gate.pending = None;
    }
}

#[tauri::command]
pub(crate) fn register_quit_checkpoint(
    window: WebviewWindow,
    state: State<'_, QuitState>,
    client: Channel<String>,
) {
    if window.label() == "main" {
        let mut gate = state.0.lock().unwrap();
        if !gate.exiting && (gate.pending.is_none() || gate.client.is_none()) {
            gate.client = Some(client);
        }
    }
}

#[tauri::command]
pub(crate) fn report_quit_checkpoint(
    window: WebviewWindow,
    state: State<'_, QuitState>,
    ticket: String,
    saved: Outcome,
) {
    if window.label() == "main" {
        state.0.lock().unwrap().acknowledge(&ticket, saved);
    }
}

fn exit(app: &AppHandle) {
    app.state::<super::BackendState>()
        .backend
        .lock()
        .unwrap()
        .close();
    super::clear_backend_pid(app);
    app.exit(0);
}

#[cfg(windows)]
fn confirm_unfinished() -> bool {
    use windows::core::w;
    use windows::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SETFOREGROUND, MB_YESNO,
    };
    // SAFETY: no owner handle. Both strings are static, null-terminated UTF-16.
    unsafe {
        MessageBoxW(None,
            w!("Yomikura could not confirm that all device downloads and maintenance tasks are ready to stop. Recent progress may be lost. Quit anyway?"),
            w!("Quit Yomikura?"),MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SETFOREGROUND) == IDYES
    }
}

#[cfg(not(windows))]
fn confirm_unfinished() -> bool {
    false
}

pub(crate) fn request(app: &AppHandle) {
    let state = app.state::<QuitState>();
    let mut gate = state.0.lock().unwrap();
    if gate.pending.is_some() || gate.exiting {
        return;
    }
    let client = gate.client.clone();
    let (tx, rx) = mpsc::channel();
    let ticket = uuid::Uuid::new_v4().to_string();
    gate.pending = Some((ticket.clone(), tx));
    drop(gate);
    let delivered = client
        .as_ref()
        .is_some_and(|c| c.send(ticket.clone()).is_ok());
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = if delivered {
            rx.recv_timeout(Duration::from_secs(15)).ok()
        } else {
            None
        };
        let state = app.state::<QuitState>();
        if !state
            .0
            .lock()
            .unwrap()
            .pending
            .as_ref()
            .is_some_and(|(id, _)| id == &ticket)
        {
            return;
        }
        let quit = match result {
            Some(Outcome::Ready) => true,
            Some(Outcome::Busy) => false,
            Some(Outcome::Failed) | None => confirm_unfinished(),
        };
        if !state.0.lock().unwrap().finish(&ticket, quit) {
            return;
        }
        if quit {
            exit(&app);
        } else {
            if let Some(client) = client {
                let _ = client.send(format!("cancel:{ticket}"));
            }
            super::desktop_launch::show_main_window(&app, None);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_current_quit_can_finish_or_resume() {
        let (tx, rx) = mpsc::channel();
        let mut gate = Gate {
            pending: Some(("current".into(), tx)),
            ..Default::default()
        };
        gate.acknowledge("old", Outcome::Ready);
        assert!(rx.try_recv().is_err());
        gate.acknowledge("current", Outcome::Busy);
        assert_eq!(rx.try_recv(), Ok(Outcome::Busy));
        assert!(!gate.finish("old", true));
        assert!(gate.finish("current", false));
        assert!(!gate.finish("current", true));
        assert!(!gate.exiting);
    }
    #[test]
    fn reload_invalidates_pending_acknowledgement() {
        let state = QuitState::default();
        let (tx, rx) = mpsc::channel();
        state.0.lock().unwrap().pending = Some(("page".into(), tx));
        state.clear_client();
        assert!(rx.recv().is_err());
        assert!(!state.0.lock().unwrap().finish("page", true));
    }
}
