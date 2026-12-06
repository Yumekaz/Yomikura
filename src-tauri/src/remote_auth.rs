use reqwest::header::{
    HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, COOKIE, LOCATION, SET_COOKIE,
    WWW_AUTHENTICATE,
};
use reqwest::{Client, RequestBuilder, Response, StatusCode, Url};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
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

enum Credential {
    Basic(HeaderValue),
    SimpleLogin(HeaderValue),
}

impl Credential {
    fn apply(&self, request: RequestBuilder) -> RequestBuilder {
        match self {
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
    let credential = if basic_challenge(&challenge) {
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

#[tauri::command]
pub(crate) async fn request_suwayomi(
    state: State<'_, RemoteLibraryAuth>,
    session_id: String,
    server_base_url: String,
    url: String,
    body: Option<String>,
) -> Result<LibraryResponse, String> {
    let session = state
        .webview
        .lock()
        .map_err(|_| NOT_AVAILABLE)?
        .sessions
        .get(&session_id)
        .cloned()
        .ok_or_else(|| SIGN_IN_NEEDED.to_string())?;
    let graphql = body.is_some();
    let target = check_destination(&session.base, &server_base_url, &url, graphql)?;
    let request = if let Some(body) = body {
        if body.len() > MAX_REQUEST_BYTES {
            return Err("The protected library request exceeded the size limit.".into());
        }
        graphql_request(&session.client, target, body)
    } else {
        session.client.get(target)
    };
    let response = session
        .credential
        .apply(request)
        .send()
        .await
        .map_err(connection_error)?;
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
    if basic_expired || simple_expired {
        webview.sessions.remove(&session_id);
        return Ok(LibraryResponse {
            status: StatusCode::UNAUTHORIZED.as_u16(),
            content_type: JSON.to_owned(),
            bytes: Vec::new(),
            session_expired: true,
        });
    }
    Ok(LibraryResponse {
        status: status.as_u16(),
        content_type,
        bytes,
        session_expired: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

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
