use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{sync_channel, Receiver, SyncSender},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{State, WebviewWindow};

const LIFETIME: Duration = Duration::from_secs(600);
const RETURN_PAGE: &str = include_str!("../../public/tracker-return.html");
const RETURN_SCRIPT: &str = include_str!("../../public/tracker-return.js");
const RETURN_PATH: &str = "/desktop-tracker-return.html";
const MAX_REQUEST: u64 = 16 * 1024;

#[derive(Default)]
pub(crate) struct TrackerCallback(Mutex<Option<Pending>>);

impl TrackerCallback {
    pub(crate) fn clear(&self) {
        if let Ok(mut pending) = self.0.lock() {
            *pending = None;
        }
    }
}

struct Pending {
    nonce: String,
    result: Receiver<TrackerReply>,
    cancelled: Arc<AtomicBool>,
}

impl Drop for Pending {
    fn drop(&mut self) {
        self.cancelled.store(true, Ordering::Release);
    }
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct TrackerReply {
    nonce: String,
    tracker_id: u8,
    value: Option<String>,
    #[serde(default)]
    denied: bool,
}

#[tauri::command]
pub(crate) fn begin_tracker_callback(
    state: State<'_, TrackerCallback>,
    window: WebviewWindow,
    nonce: String,
    tracker_id: u8,
) -> Result<String, &'static str> {
    if window.label() != "main"
        || nonce.len() != 32
        || !nonce
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        || !matches!(tracker_id, 1 | 2 | 4 | 5)
    {
        return Err("Invalid tracker sign-in request.");
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(|_| "Could not open the local tracker sign-in return address.")?;
    let address = listener
        .local_addr()
        .map_err(|_| "Could not read the return address.")?;
    listener
        .set_nonblocking(true)
        .map_err(|_| "Could not open the tracker return address.")?;
    let (send, result) = sync_channel(1);
    let cancelled = Arc::new(AtomicBool::new(false));
    let pending = Pending {
        nonce: nonce.clone(),
        result,
        cancelled: cancelled.clone(),
    };
    let mut locked = state
        .0
        .lock()
        .map_err(|_| "Tracker sign-in is unavailable.")?;
    let host = address.to_string();
    std::thread::Builder::new()
        .name("tracker-return".into())
        .spawn(move || listen(listener, &host, &nonce, tracker_id, send, &cancelled))
        .map_err(|_| "Could not wait for the tracker’s response.")?;
    *locked = Some(pending);
    Ok(format!("http://{address}{RETURN_PATH}"))
}

fn listen(
    listener: TcpListener,
    host: &str,
    nonce: &str,
    tracker_id: u8,
    send: SyncSender<TrackerReply>,
    cancelled: &AtomicBool,
) {
    let until = Instant::now() + LIFETIME;
    while !cancelled.load(Ordering::Acquire) && Instant::now() < until {
        match listener.accept() {
            Ok((mut stream, _)) => {
                if let Ok(Some(reply)) = respond(&mut stream, host, nonce, tracker_id) {
                    let _ = send.try_send(reply);
                    break;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => break,
        }
    }
}

#[tauri::command]
pub(crate) fn take_tracker_callback(
    state: State<'_, TrackerCallback>,
    window: WebviewWindow,
    nonce: String,
) -> Option<TrackerReply> {
    if window.label() != "main" {
        return None;
    }
    let mut pending = state.0.lock().ok()?;
    let attempt = pending.as_ref().filter(|attempt| attempt.nonce == nonce)?;
    let reply = attempt.result.try_recv().ok()?;
    *pending = None;
    Some(reply)
}

#[tauri::command]
pub(crate) fn cancel_tracker_callback(
    state: State<'_, TrackerCallback>,
    window: WebviewWindow,
    nonce: String,
) {
    if window.label() != "main" {
        return;
    }
    if let Ok(mut pending) = state.0.lock() {
        if pending
            .as_ref()
            .is_some_and(|attempt| attempt.nonce == nonce)
        {
            *pending = None;
        }
    }
}

fn respond(
    stream: &mut TcpStream,
    host: &str,
    nonce: &str,
    tracker_id: u8,
) -> std::io::Result<Option<TrackerReply>> {
    let timeout = Some(Duration::from_secs(1));
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)?;
    // Take bounds both the request lines and body, even if the browser
    // closes an idle popup or a local client supplies an invalid length.
    let mut read = BufReader::new((&mut *stream).take(MAX_REQUEST));
    let mut request = String::new();
    read.read_line(&mut request)?;
    let route = request.split_ascii_whitespace().take(2).collect::<Vec<_>>();
    let mut request_host = false;
    let mut origin = false;
    let mut json = false;
    let mut length = 0;
    loop {
        let mut header = String::new();
        if read.read_line(&mut header)? == 0 {
            return Ok(None);
        }
        if header == "\r\n" {
            break;
        }
        if let Some((name, value)) = header.trim_end().split_once(':') {
            match name.to_ascii_lowercase().as_str() {
                "host" => request_host = value.trim() == host,
                "origin" => origin = value.trim().strip_prefix("http://") == Some(host),
                "content-length" => length = value.trim().parse().unwrap_or(0),
                "content-type" => json = value.trim() == "application/json",
                _ => {}
            }
        }
    }
    let mut reply = None;
    let (status, content_type, contents) = match route.as_slice() {
        ["GET", RETURN_PATH] if request_host => ("200 OK", "text/html; charset=utf-8", RETURN_PAGE),
        ["GET", "/tracker-return.js"] if request_host => {
            ("200 OK", "text/javascript; charset=utf-8", RETURN_SCRIPT)
        }
        ["POST", "/tracker-result"]
            if request_host && origin && json && (1..=10_000).contains(&length) =>
        {
            let mut body = vec![0; length];
            read.read_exact(&mut body)?;
            reply = serde_json::from_slice::<TrackerReply>(&body)
                .ok()
                .filter(|value| value.nonce == nonce && value.tracker_id == tracker_id);
            if reply.is_some() {
                ("204 No Content", "text/plain", "")
            } else {
                ("400 Bad Request", "text/plain", "")
            }
        }
        _ => ("404 Not Found", "text/plain", ""),
    };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n{contents}",
        contents.len()
    )?;
    Ok(reply)
}
