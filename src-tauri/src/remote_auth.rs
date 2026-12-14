use reqwest::header::{
    HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, COOKIE, LOCATION, SET_COOKIE,
    WWW_AUTHENTICATE,
};
use reqwest::{Client, RequestBuilder, Response, StatusCode, Url};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::State;

const JSON: &str = "application/json";
const GRAPHQL_ACCEPT: &str = "application/graphql-response+json, application/json";
const LIBRARY_PROBE: &str = include_str!("../../src/api/graphql/queries/protectedLibrary.graphql");
const CONNECTION_TIMEOUT: Duration = Duration::from_secs(10);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_REQUEST_BYTES: usize = 8 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
const MAX_SESSIONS: usize = 16;
const SIGN_IN_NEEDED: &str =
    "This library connection has ended. Sign in again in Connection settings.";
const NOT_AVAILABLE: &str = "Could not access the protected library connection.";

struct Session {
    base: Url,
    client: Client,
    credential: Credential,
}

// UI Login is available on the supported single-library server releases.
// Keep the refresh token native and only ever send it to the original GraphQL URL.
struct UiLogin {
    access: tauri::async_runtime::Mutex<HeaderValue>,
    refresh: String,
    renewal: tauri::async_runtime::Mutex<Option<(Instant, Result<(), String>)>>,
}
impl UiLogin {
    // Share a completed renewal (including a temporary failure) with requests
    // already in flight. A later intentional retry may try again immediately.
    async fn renew<F, Fut>(
        &self,
        started: Instant,
        sent: &HeaderValue,
        exchange: F,
    ) -> Result<(), String>
    where
        F: FnOnce() -> Fut,
        Fut: std::future::Future<Output = Result<HeaderValue, String>>,
    {
        let mut last = self.renewal.lock().await;
        if *self.access.lock().await != *sent {
            return Ok(());
        }
        if let Some((when, result)) = &*last {
            if started <= *when {
                return result.clone();
            }
        }
        let result = match exchange().await {
            Ok(token) => {
                *self.access.lock().await = token;
                Ok(())
            }
            Err(message) => Err(message),
        };
        *last = Some((Instant::now(), result.clone()));
        result
    }
}

const LOGIN: &str = include_str!("../../src/api/graphql/queries/uiLogin.graphql");
const REFRESH: &str = include_str!("../../src/api/graphql/queries/uiRefresh.graphql");
const ABOUT: &str = include_str!("../../src/api/graphql/queries/uiServer.graphql");
const RETRY: &str = "Suwayomi sign-in is temporarily unavailable. Check the connection and retry.";
fn supported_server(value: &serde_json::Value) -> bool {
    value["name"] == "Suwayomi-Server"
        && matches!(
            value["version"].as_str().map(|v| v.trim_start_matches('v')),
            Some("2.4.2373" | "2.3.2243")
        )
}

fn bearer(value: &serde_json::Value) -> Result<HeaderValue, String> {
    let token = value
        .as_str()
        .filter(|v| !v.is_empty() && v.len() <= 16384)
        .ok_or(RETRY)?;
    let mut header = HeaderValue::from_str(&format!("Bearer {token}")).map_err(|_| RETRY)?;
    header.set_sensitive(true);
    Ok(header)
}

async fn ui_exchange(
    client: &Client,
    url: &Url,
    document: &str,
    input: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({"query":document, "variables":{"input":input}});
    let response = graphql_request(client, url.clone(), body.to_string())
        .send()
        .await
        .map_err(connection_error)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        return Err(SIGN_IN_NEEDED.into());
    }
    if !response.status().is_success() {
        return Err(RETRY.into());
    }
    let bytes = read_bytes(response, 65536).await?;
    serde_json::from_slice(&bytes).map_err(|_| RETRY.into())
}

async fn ui_login(
    client: &Client,
    url: &Url,
    username: &str,
    password: &str,
    check: impl Fn() -> Result<(), String>,
) -> Result<Credential, String> {
    let about = ui_exchange(client, url, ABOUT, serde_json::Value::Null).await?;
    if !supported_server(&about["data"]["aboutServer"]) {
        return Err("UI Login needs a supported single-library Suwayomi version.".into());
    }
    let probe = ui_exchange(client, url, LIBRARY_PROBE, serde_json::Value::Null).await?;
    if !denied_graphql_request(probe.to_string().as_bytes()) {
        return Err(
            "The server did not request UI Login. Check the address and login mode.".into(),
        );
    }
    check()?;
    let response = ui_exchange(
        client,
        url,
        LOGIN,
        serde_json::json!({"username":username,"password":password}),
    )
    .await?;
    let data = &response["data"]["login"];
    let refresh = data["refreshToken"]
        .as_str()
        .filter(|v| !v.is_empty() && v.len() <= 16384)
        .ok_or(
            "Sign-in was not confirmed. Check your server's login mode, username and password.",
        )?;
    Ok(Credential::Ui(UiLogin {
        access: tauri::async_runtime::Mutex::new(bearer(&data["accessToken"])?),
        refresh: refresh.into(),
        renewal: tauri::async_runtime::Mutex::new(None),
    }))
}

fn read_only(body: Option<&str>) -> bool {
    let Some(body) = body else { return true };
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .is_some_and(|data| {
            data["query"].as_str().is_some_and(|query| {
                query.trim_start().starts_with("query ") && !query.contains("mutation")
            })
        })
}

fn rejected_refresh(result: &serde_json::Value) -> bool {
    result["errors"].as_array().is_some_and(|errors| {
        errors.iter().any(|e| {
            let text = e["message"]
                .as_str()
                .unwrap_or_default()
                .to_ascii_lowercase();
            text.contains("unauthorized")
                || text.contains("expired")
                || text.contains("invalid token")
                || text.contains("signature verification")
                || text.contains("signature resulted invalid")
                || text.contains("token intended for different audience")
                || text.contains("cannot use access token")
        })
    })
}

enum Credential {
    Ui(UiLogin),
    Basic(HeaderValue),
    SimpleLogin(HeaderValue),
}

impl Credential {
    async fn apply(&self, request: RequestBuilder) -> RequestBuilder {
        match self {
            Self::Ui(login) => request.header(AUTHORIZATION, login.access.lock().await.clone()),
            Self::Basic(value) => request.header(AUTHORIZATION, value.clone()),
            Self::SimpleLogin(value) => request.header(COOKIE, value.clone()),
        }
    }
}

#[derive(Default)]
pub(crate) struct RemoteLibraryAuth {
    webview: Mutex<WebviewSessions>,
}

#[derive(Default)]
struct WebviewSessions {
    generation: u64,
    sessions: HashMap<String, Arc<Session>>,
}

impl WebviewSessions {
    fn check_generation(&self, expected: u64) -> Result<(), String> {
        if self.generation != expected {
            return Err(SIGN_IN_NEEDED.into());
        }
        Ok(())
    }
}

impl RemoteLibraryAuth {
    pub(crate) fn clear_webview_sessions(&self) {
        if let Ok(mut webview) = self.webview.lock() {
            webview.generation = webview.generation.wrapping_add(1);
            webview.sessions.clear();
        }
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SignedIn {
    session_id: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LibraryResponse {
    status: u16,
    content_type: String,
    bytes: Vec<u8>,
    session_expired: bool,
}

// Alternate path separators and encoded delimiters can be normalized by the
// HTTPS server or proxy after the client checks the base path.
fn unambiguous_path(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    !path.contains("//")
        && !path.contains(';')
        && !["%2f", "%5c", "%25", "%3b", "%2e", "%3f", "%23", "%00"]
            .iter()
            .any(|delimiter| path.contains(*delimiter))
}

fn parse_https(input: &str) -> Result<Url, String> {
    let clean = input.trim();
    if clean.contains('\\') || clean.chars().any(char::is_control) {
        return Err("Enter a valid HTTPS Suwayomi address.".into());
    }
    let url = Url::parse(clean).map_err(|_| "Enter a valid HTTPS Suwayomi address.".to_string())?;
    if url.scheme() != "https"
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || !unambiguous_path(url.path())
    {
        return Err(
            "Protected libraries require an HTTPS address without embedded credentials.".into(),
        );
    }
    Ok(url)
}

fn base_url(input: &str) -> Result<Url, String> {
    let url = parse_https(input)?;
    if url.query().is_some() {
        return Err("Enter a library address without a query string.".into());
    }
    Ok(url)
}

fn graphql_url(base: &Url) -> Result<Url, String> {
    Url::parse(&format!(
        "{}/api/graphql",
        base.as_str().trim_end_matches('/')
    ))
    .map_err(|_| "Enter a valid HTTPS Suwayomi address.".into())
}

fn check_destination(
    session_base: &Url,
    selected: &str,
    target: &str,
    post: bool,
) -> Result<Url, String> {
    let selected = base_url(selected)?;
    if session_base.as_str().trim_end_matches('/') != selected.as_str().trim_end_matches('/') {
        return Err(SIGN_IN_NEEDED.into());
    }
    let target = parse_https(target)?;
    let endpoint = format!("{}/api/", session_base.path().trim_end_matches('/'));
    if target.origin() != session_base.origin()
        || !target.path().starts_with(&endpoint)
        || post && target != graphql_url(session_base)?
    {
        return Err("This request is outside the signed-in library’s API.".into());
    }
    Ok(target)
}

fn graphql_request(client: &Client, url: Url, body: String) -> RequestBuilder {
    client
        .post(url)
        .header(ACCEPT, GRAPHQL_ACCEPT)
        .header(CONTENT_TYPE, JSON)
        .body(body)
}

fn connection_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "The protected library did not respond in time.".into()
    } else if error.is_connect() {
        "Could not connect securely to Suwayomi. Check the address and its HTTPS certificate."
            .into()
    } else {
        "The protected library request could not be completed.".into()
    }
}

fn basic_challenge(response: &Response) -> bool {
    response.status() == StatusCode::UNAUTHORIZED
        && response
            .headers()
            .get_all(WWW_AUTHENTICATE)
            .iter()
            .any(|header| {
                header
                    .to_str()
                    .ok()
                    .and_then(|value| value.split_ascii_whitespace().next())
                    .is_some_and(|scheme| scheme.eq_ignore_ascii_case("basic"))
            })
}

fn login_url(base: &Url) -> Result<Url, String> {
    Url::parse(&format!(
        "{}/login.html",
        base.as_str().trim_end_matches('/')
    ))
    .map_err(|_| "Enter a valid HTTPS Suwayomi address.".into())
}

fn login_challenge(response: &Response, login: &Url) -> bool {
    response.status() == StatusCode::SEE_OTHER
        && response
            .headers()
            .get(LOCATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|location| response.url().join(location).ok())
            .is_some_and(|mut target| {
                target.set_query(None);
                &target == login
            })
}

fn session_cookie(headers: &reqwest::header::HeaderMap) -> Result<HeaderValue, String> {
    let error = "Suwayomi did not provide a valid Simple Login session.";
    let mut cookies = headers
        .get_all(SET_COOKIE)
        .iter()
        .filter_map(|header| header.to_str().ok()?.split(';').next())
        .filter_map(|pair| pair.trim().strip_prefix("JSESSIONID="));
    let id = cookies.next().ok_or(error)?;
    if cookies.next().is_some()
        || id.is_empty()
        || id.len() > 256
        || !id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
    {
        return Err(error.into());
    }
    let mut value = HeaderValue::from_str(&format!("JSESSIONID={id}")).map_err(|_| error)?;
    value.set_sensitive(true);
    Ok(value)
}

fn login_form_token(html: &str) -> Option<&str> {
    // Suwayomi's Login template renders a UUID in this hidden input.
    let (_, field) = html.split_once("name=\"csrf-token\"")?;
    let (token, _) = field
        .trim_start()
        .strip_prefix("value=\"")?
        .split_once('"')?;
    if token.len() != 36 || uuid::Uuid::parse_str(token).is_err() {
        return None;
    }
    Some(token)
}

async fn basic_sign_in(
    client: &Client,
    root: &str,
    username: &str,
    password: &str,
) -> Result<Credential, String> {
    if username.contains(':') {
        return Err("Basic Auth usernames cannot contain a colon.".into());
    }
    let request = client
        .get(root)
        .basic_auth(username, Some(password))
        .build()
        .map_err(connection_error)?;
    let mut authorization = request
        .headers()
        .get(AUTHORIZATION)
        .cloned()
        .ok_or_else(|| "Could not prepare the protected library connection.".to_string())?;
    authorization.set_sensitive(true);
    let response = client.execute(request).await.map_err(connection_error)?;
    if !response.status().is_success() {
        return Err(
            if basic_challenge(&response) || response.status() == StatusCode::FORBIDDEN {
                "Suwayomi rejected the username or password.".into()
            } else {
                "Suwayomi did not accept the protected library request.".into()
            },
        );
    }
    Ok(Credential::Basic(authorization))
}

async fn simple_sign_in(
    client: &Client,
    login: Url,
    username: &str,
    password: &str,
) -> Result<Credential, String> {
    let form = client
        .get(login.clone())
        .send()
        .await
        .map_err(connection_error)?;
    if !form.status().is_success() {
        return Err("Suwayomi's Simple Login form could not be opened.".into());
    }
    let before = session_cookie(form.headers())?;
    let html = read_bytes(form, 256 * 1024).await?;
    let token = std::str::from_utf8(&html)
        .ok()
        .and_then(login_form_token)
        .ok_or("Suwayomi's Simple Login form could not be verified.")?;
    let encoded = form_urlencoded::Serializer::new(String::new())
        .append_pair("user", username)
        .append_pair("pass", password)
        .append_pair("csrf-token", token)
        .finish();
    let response = client
        .post(login)
        .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
        .header(COOKIE, before.clone())
        .body(encoded)
        .send()
        .await
        .map_err(connection_error)?;
    if response.status() != StatusCode::SEE_OTHER {
        return Err("Suwayomi rejected the username or password.".into());
    }
    // The pinned server changes its session ID at successful login. Always use
    // the new session, and verify it with Suwayomi before returning a handle.
    let signed_in = session_cookie(response.headers())?;
    if signed_in == before {
        return Err("Suwayomi did not start a signed-in session.".into());
    }
    Ok(Credential::SimpleLogin(signed_in))
}

fn denied_graphql_request(body: &[u8]) -> bool {
    const MESSAGE: &str = " : Unauthorized";
    let Ok(body) = std::str::from_utf8(body) else {
        return false;
    };
    if !body.contains(MESSAGE) {
        return false;
    }
    let Ok(result) = serde_json::from_str::<serde_json::Value>(body) else {
        return false;
    };
    result["errors"].as_array().is_some_and(|errors| {
        errors.iter().any(|error| {
            error["message"]
                .as_str()
                .and_then(|message| message.lines().next())
                .is_some_and(|line| {
                    line.starts_with("Exception while fetching data (") && line.ends_with(MESSAGE)
                })
        })
    })
}

async fn simple_session_ended(session: &Session) -> bool {
    let Ok(login) = login_url(&session.base) else {
        return false;
    };
    let root = format!("{}/", session.base.as_str().trim_end_matches('/'));
    session
        .credential
        .apply(session.client.get(root))
        .await
        .send()
        .await
        .is_ok_and(|response| login_challenge(&response, &login))
}

async fn read_bytes(mut response: Response, limit: usize) -> Result<Vec<u8>, String> {
    const TOO_LARGE: &str = "The protected library response exceeded the size limit.";
    if response
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return Err(TOO_LARGE.into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(connection_error)? {
        if chunk.len() > limit - bytes.len() {
            return Err(TOO_LARGE.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[tauri::command]
pub(crate) async fn sign_in_suwayomi(
    state: State<'_, RemoteLibraryAuth>,
    server_base_url: String,
    username: String,
    password: String,
    ui_login_mode: Option<bool>,
) -> Result<SignedIn, String> {
    let generation = state.webview.lock().map_err(|_| NOT_AVAILABLE)?.generation;
    let base = base_url(&server_base_url)?;
    if username.trim().is_empty()
        || password.is_empty()
        || username.len() > 4096
        || password.len() > 4096
        || username
            .chars()
            .chain(password.chars())
            .any(char::is_control)
    {
        return Err("Enter a valid Suwayomi username and password.".into());
    }
    // Reqwest's rustls platform verifier uses the OS trust store. Keep the
    // TLS verifier active and decline redirects before any authenticated request.
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(CONNECTION_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(connection_error)?;
    let url = graphql_url(&base)?;
    // The root identifies the configured sign-in method without credentials.
    let root = format!("{}/", base.as_str().trim_end_matches('/'));
    let login = login_url(&base)?;
    let challenge = client
        .get(root.as_str())
        .send()
        .await
        .map_err(connection_error)?;
    state
        .webview
        .lock()
        .map_err(|_| NOT_AVAILABLE)?
        .check_generation(generation)?;
    let credential = if ui_login_mode.unwrap_or(false) {
        ui_login(&client, &url, &username, &password, || {
            state
                .webview
                .lock()
                .map_err(|_| NOT_AVAILABLE)?
                .check_generation(generation)
        })
        .await?
    } else if basic_challenge(&challenge) {
        basic_sign_in(&client, &root, &username, &password).await?
    } else if login_challenge(&challenge, &login) {
        simple_sign_in(&client, login, &username, &password).await?
    } else {
        return Err(
            "This address did not request Suwayomi Simple Login or Basic Auth. Check the server’s sign-in mode and final HTTPS address."
                .into(),
        );
    };
    let body = serde_json::json!({
        "query": LIBRARY_PROBE,
        "operationName": "YomikuraProtectedLibrary",
    });
    let response = credential
        .apply(graphql_request(&client, url, body.to_string()))
        .await
        .send()
        .await
        .map_err(connection_error)?;
    if !response.status().is_success() {
        return Err("Suwayomi did not accept the protected library request.".into());
    }
    let probe = read_bytes(response, 64 * 1024).await?;
    let result: serde_json::Value = serde_json::from_slice(&probe)
        .map_err(|_| "The server did not return a Suwayomi library response.".to_string())?;
    if !result["data"]["categories"]["nodes"].is_array()
        || result["errors"]
            .as_array()
            .is_some_and(|errors| !errors.is_empty())
    {
        return Err("The server declined access to its library.".into());
    }

    // Only a verified login may install a session. A later frontend operation
    // must present the same opaque handle and server base for every request.
    let mut webview = state.webview.lock().map_err(|_| NOT_AVAILABLE)?;
    webview.check_generation(generation)?;
    if webview.sessions.len() >= MAX_SESSIONS {
        return Err("Close unused library connections before signing in again.".into());
    }
    let session_id = uuid::Uuid::new_v4().to_string();
    webview.sessions.insert(
        session_id.clone(),
        Arc::new(Session {
            base,
            client,
            credential,
        }),
    );
    Ok(SignedIn { session_id })
}

#[tauri::command]
pub(crate) fn clear_suwayomi_session(
    state: State<'_, RemoteLibraryAuth>,
    session_id: String,
) -> Result<(), String> {
    state
        .webview
        .lock()
        .map_err(|_| NOT_AVAILABLE)?
        .sessions
        .remove(&session_id);
    Ok(())
}

// Accept archive bytes only. The native side chooses the endpoint-bound
// GraphQL document, multipart map, filename and field names.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ArchiveRequest {
    session_id: String,
    server_base_url: String,
    flags: Option<ArchiveSections>,
}
#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ArchiveSections {
    include_manga: bool,
    include_categories: bool,
    include_chapters: bool,
    include_history: bool,
    include_tracking: bool,
    include_client_data: bool,
    include_server_settings: bool,
}

fn archive_form(bytes: &[u8], flags: Option<ArchiveSections>) -> Result<(String, Vec<u8>), String> {
    if !(18..=512 * 1024 * 1024).contains(&bytes.len()) || !bytes.starts_with(&[31, 139, 8]) {
        return Err("Choose a valid .tachibk backup within 512 MiB.".into());
    }
    let docs =
        include_str!("../../src/api/graphql/mutations/backups.graphql").replace("\r\n", "\n");
    let (operation, variables) = match flags {
        None => ("query ValidateBackup", serde_json::json!({"backup":null})),
        Some(ref f) => {
            if (!f.include_manga && (f.include_chapters || f.include_history || f.include_tracking))
                || !(f.include_manga
                    || f.include_categories
                    || f.include_client_data
                    || f.include_server_settings)
            {
                return Err("Review the selected backup sections.".into());
            }
            (
                "mutation RestoreBackup",
                serde_json::json!({"backup":null,"flags":f}),
            )
        }
    };
    let query = docs
        .split("\n\n")
        .map(str::trim)
        .find(|d| d.starts_with(operation))
        .ok_or("Backup document unavailable.")?;
    let operations = serde_json::json!({"query":query,"variables":variables});
    let boundary = format!("yomikura-{}", uuid::Uuid::new_v4());
    let prefix=format!("--{boundary}\r\nContent-Disposition: form-data; name=\"operations\"\r\n\r\n{operations}\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"map\"\r\n\r\n{{\"0\":[\"variables.backup\"]}}\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"0\"; filename=\"library.tachibk\"\r\nContent-Type: application/gzip\r\n\r\n");
    let mut form = Vec::with_capacity(bytes.len() + prefix.len() + 64);
    form.extend_from_slice(prefix.as_bytes());
    form.extend_from_slice(bytes);
    form.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    Ok((format!("multipart/form-data; boundary={boundary}"), form))
}

#[tauri::command]
pub(crate) async fn upload_library_backup(
    state: State<'_, RemoteLibraryAuth>,
    request: tauri::ipc::Request<'_>,
) -> Result<LibraryResponse, String> {
    let description = request
        .headers()
        .get("x-yomikura-backup")
        .and_then(|v| v.to_str().ok())
        .filter(|value| value.len() <= 8192)
        .ok_or(NOT_AVAILABLE)?;
    let input: ArchiveRequest = serde_json::from_str(description).map_err(|_| NOT_AVAILABLE)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Invalid backup upload.".into());
    };
    let url = graphql_url(&base_url(&input.server_base_url)?)?;
    let form = archive_form(bytes, input.flags)?;
    reply(
        request_library(
            &state,
            input.session_id,
            input.server_base_url,
            url.into(),
            None,
            Some(form),
        )
        .await,
    )
}

#[tauri::command]
pub(crate) async fn request_suwayomi(
    state: State<'_, RemoteLibraryAuth>,
    session_id: String,
    server_base_url: String,
    url: String,
    body: Option<String>,
) -> Result<LibraryResponse, String> {
    reply(request_library(&state, session_id, server_base_url, url, body, None).await)
}

fn reply(result: Result<LibraryResponse, String>) -> Result<LibraryResponse, String> {
    match result {
        Err(message) if message == SIGN_IN_NEEDED => Ok(LibraryResponse {
            status: StatusCode::UNAUTHORIZED.as_u16(),
            content_type: JSON.to_owned(),
            bytes: Vec::new(),
            session_expired: true,
        }),
        response => response,
    }
}

async fn request_library(
    state: &RemoteLibraryAuth,
    session_id: String,
    server_base_url: String,
    url: String,
    body: Option<String>,
    mut upload: Option<(String, Vec<u8>)>,
) -> Result<LibraryResponse, String> {
    let session = state
        .webview
        .lock()
        .map_err(|_| NOT_AVAILABLE)?
        .sessions
        .get(&session_id)
        .cloned()
        .ok_or_else(|| SIGN_IN_NEEDED.to_string())?;
    let is_upload = upload.is_some();
    let graphql = body.is_some() || is_upload;
    let target = check_destination(&session.base, &server_base_url, &url, graphql)?;
    let current = || -> Result<(), String> {
        if !state
            .webview
            .lock()
            .map_err(|_| NOT_AVAILABLE)?
            .sessions
            .contains_key(&session_id)
        {
            return Err(SIGN_IN_NEEDED.into());
        }
        Ok(())
    };
    let started = Instant::now();
    let mut renewed = false;
    loop {
        let request = if let Some((content_type, form)) = upload.take() {
            session
                .client
                .post(target.clone())
                .header(ACCEPT, GRAPHQL_ACCEPT)
                .header(CONTENT_TYPE, content_type)
                .timeout(Duration::from_secs(120))
                .body(form)
        } else if let Some(body) = body.as_ref() {
            if body.len() > MAX_REQUEST_BYTES {
                return Err("The protected library request exceeded the size limit.".into());
            }
            graphql_request(&session.client, target.clone(), body.clone())
        } else {
            session.client.get(target.clone())
        };
        let (request, sent) = if let Credential::Ui(login) = &session.credential {
            let access = login.access.lock().await.clone();
            (request.header(AUTHORIZATION, access.clone()), Some(access))
        } else {
            (session.credential.apply(request).await, None)
        };
        current()?;
        let response = request.send().await.map_err(connection_error)?;
        let status = response.status();
        let basic_expired =
            matches!(&session.credential, Credential::Basic(_)) && basic_challenge(&response);
        let content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_owned();
        let bytes = if status.is_success() {
            read_bytes(response, MAX_RESPONSE_BYTES).await?
        } else {
            Vec::new()
        };
        let mut ui_expired = false;
        if let (Credential::Ui(login), Some(sent)) = (&session.credential, sent) {
            if status == StatusCode::UNAUTHORIZED || graphql && denied_graphql_request(&bytes) {
                if !renewed {
                    let result = login
                        .renew(started, &sent, || async {
                            current()?;
                            let result = ui_exchange(
                                &session.client,
                                &graphql_url(&session.base)?,
                                REFRESH,
                                serde_json::json!({"refreshToken":login.refresh}),
                            )
                            .await?;
                            if rejected_refresh(&result) {
                                return Err(SIGN_IN_NEEDED.into());
                            }
                            bearer(&result["data"]["refreshToken"]["accessToken"])
                        })
                        .await;
                    match result {
                        Ok(()) => {}
                        Err(message) if message == SIGN_IN_NEEDED => ui_expired = true,
                        Err(message) => return Err(message),
                    }
                    if !ui_expired {
                        current()?;
                        if is_upload || !read_only(body.as_deref()) {
                            return Err(
                                "Connection renewed. Review the change before trying again.".into(),
                            );
                        }
                        renewed = true;
                        continue;
                    }
                } else {
                    ui_expired = true;
                }
            }
        }
        let simple_expired = matches!(&session.credential, Credential::SimpleLogin(_))
            && (matches!(
                status,
                StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN | StatusCode::NOT_FOUND
            ) || graphql && denied_graphql_request(&bytes))
            && simple_session_ended(&session).await;
        let mut webview = state.webview.lock().map_err(|_| NOT_AVAILABLE)?;
        if !webview.sessions.contains_key(&session_id) {
            return Err(SIGN_IN_NEEDED.into());
        }
        if ui_expired || basic_expired || simple_expired {
            webview.sessions.remove(&session_id);
            return Err(SIGN_IN_NEEDED.into());
        }
        return Ok(LibraryResponse {
            status: status.as_u16(),
            content_type,
            bytes,
            session_expired: false,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_native_renewal_retains_a_transient_failure_only_for_its_wave() {
        tauri::async_runtime::block_on(async {
            let sent = HeaderValue::from_static("fixture");
            let login = UiLogin {
                access: tauri::async_runtime::Mutex::new(sent.clone()),
                refresh: String::new(),
                renewal: tauri::async_runtime::Mutex::new(None),
            };
            let started = Instant::now();
            assert!(login
                .renew(started, &sent, || async { Err(RETRY.into()) })
                .await
                .is_err());
            let duplicate = login
                .renew(started, &sent, || async { panic!("duplicate refresh") })
                .await;
            assert_eq!(duplicate.unwrap_err(), RETRY);
            login
                .renew(Instant::now() + Duration::from_millis(1), &sent, || async {
                    Ok(HeaderValue::from_static("new"))
                })
                .await
                .unwrap();
            login
                .renew(started, &sent, || async {
                    panic!("old response should reuse the new access")
                })
                .await
                .unwrap();
        });
    }

    #[test]
    fn archive_parts_are_fixed_and_distinct() {
        let mut bytes = vec![31, 139, 8];
        bytes.extend([0; 18]);
        let (_, form) = archive_form(&bytes, None).unwrap();
        let text = String::from_utf8_lossy(&form);
        assert!(text.contains("query ValidateBackup") && !text.contains("mutation RestoreBackup"));
        assert!(text.contains("variables.backup"));
        let flags = ArchiveSections {
            include_manga: false,
            include_categories: true,
            include_history: false,
            include_tracking: false,
            include_chapters: false,
            include_client_data: false,
            include_server_settings: false,
        };
        let (_, form) = archive_form(&bytes, Some(flags)).unwrap();
        let text = String::from_utf8_lossy(&form);
        assert!(text.contains("mutation RestoreBackup") && !text.contains("query ValidateBackup"));
        assert!(text.contains(r#""includeManga":false"#));
        assert!(archive_form(b"not an archive", None).is_err());
        assert!(serde_json::from_str::<ArchiveSections>(r#"{"includeManga":true}"#).is_err());
    }
    #[test]
    fn ui_login_limits_and_renewal() {
        assert!(supported_server(
            &serde_json::json!({"name":"Suwayomi-Server","version":"2.4.2373"})
        ));
        assert!(!supported_server(
            &serde_json::json!({"name":"Suwayomi-Server","version":"3.0.0"})
        ));
        assert!(bearer(&serde_json::json!("fixture"))
            .unwrap()
            .is_sensitive());
        assert!(rejected_refresh(
            &serde_json::json!({"errors":[{"message":"The Token’s Signature resulted invalid when verified"}]})
        ));
        assert!(read_only(None));
        assert!(read_only(Some(
            r#"{"query":"query Books { mangas { totalCount } }"}"#
        )));
        assert!(!read_only(Some(
            r#"{"query":"mutation Change { update }"}"#
        )));
        assert!(!read_only(Some("unknown")));
        assert!(rejected_refresh(
            &serde_json::json!({"errors":[{"message":"Token expired"}]})
        ));
        assert!(!rejected_refresh(
            &serde_json::json!({"errors":[{"message":"Unavailable"}]})
        ));
    }

    #[test]
    fn full_page_load_clears_sessions_and_invalidates_inflight_sign_in() {
        let state = RemoteLibraryAuth::default();
        let mut webview = state.webview.lock().unwrap();
        let original_generation = webview.generation;
        webview.sessions.insert(
            "previous-document".into(),
            Arc::new(Session {
                base: base_url("https://library.example").unwrap(),
                client: Client::new(),
                credential: Credential::Basic(HeaderValue::from_static("fixture")),
            }),
        );
        drop(webview);

        state.clear_webview_sessions();

        let webview = state.webview.lock().unwrap();
        assert!(webview.sessions.is_empty());
        assert!(webview.check_generation(original_generation).is_err());
        assert!(webview.check_generation(webview.generation).is_ok());
    }

    #[test]
    fn restricts_credentials_to_the_exact_https_library_api() {
        let base = base_url("https://library.example/yomikura/").unwrap();
        let allowed = "https://library.example/yomikura/api/graphql";
        assert!(
            check_destination(&base, "https://library.example/yomikura", allowed, true).is_ok()
        );
        assert!(check_destination(
            &base,
            base.as_str(),
            "https://library.example/yomikura/api/v1/manga/1/thumbnail?timestamp=7",
            false
        )
        .is_ok());
        for blocked in [
            "http://library.example/yomikura/api/graphql",
            "https://other.example/yomikura/api/graphql",
            "https://library.example:9443/yomikura/api/graphql",
            "https://user@library.example/yomikura/api/graphql",
            "https://library.example/api/graphql",
            "https://library.example/yomikura-copy/api/graphql",
            "https://library.example/yomikura/api/../../login.html",
            "https://library.example/yomikura/api/%252e%252e%252fother",
            "https://library.example/yomikura/api/x%2Fy",
            "https://library.example/yomikura/api/x;test",
            "https://library.example/yomikura/api/graphql#test",
            "https://library.example/yomikura/apis/graphql",
        ] {
            assert!(
                check_destination(&base, base.as_str(), blocked, false).is_err(),
                "{blocked}"
            );
        }
        assert!(check_destination(&base, "https://library.example/other", allowed, true).is_err());
        assert!(check_destination(
            &base,
            base.as_str(),
            "https://library.example/yomikura/api/images",
            true
        )
        .is_err());
    }

    #[test]
    fn rejects_invalid_library_base_addresses() {
        for blocked in [
            "http://library.example",
            "https://user:secret@library.example",
            "https://library.example/api?query",
            "https://library.example/#fragment",
        ] {
            assert!(base_url(blocked).is_err(), "{blocked}");
        }
    }

    #[test]
    fn uses_only_the_login_session_cookie_and_uuid() {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.append(SET_COOKIE, HeaderValue::from_static("theme=dark; Path=/"));
        headers.append(
            SET_COOKIE,
            HeaderValue::from_static("JSESSIONID=node01.example; Path=/; HttpOnly"),
        );
        let cookie = session_cookie(&headers).unwrap();
        assert_eq!(cookie.to_str().unwrap(), "JSESSIONID=node01.example");
        assert!(cookie.is_sensitive());
        headers.append(SET_COOKIE, HeaderValue::from_static("JSESSIONID=other"));
        assert!(session_cookie(&headers).is_err());
        assert!(login_form_token(r#"<input name="csrf-token" value="not-a-token">"#).is_none());
        assert_eq!(
            login_form_token(
                r#"<input name="csrf-token" value="5cb02f81-4b02-4f7c-84e8-dc9a6147f24c">"#
            ),
            Some("5cb02f81-4b02-4f7c-84e8-dc9a6147f24c")
        );
    }

    #[test]
    fn recognizes_the_server_authentication_error_without_treating_data_as_an_error() {
        assert!(denied_graphql_request(
            br#"{"errors":[{"message":"Exception while fetching data (/categories) : Unauthorized\r\nDetails"}]}"#
        ));
        assert!(!denied_graphql_request(
            br#"{"data":{"title":"Exception while fetching data (/categories) : Unauthorized"}}"#
        ));
    }
}
