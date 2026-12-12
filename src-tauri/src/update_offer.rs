//! Only the configured desktop feed can create an updater resource.
//! Eligibility here is distinct from maintenance admission at install time.
use serde::Serialize;
use serde_json::Value;
use tauri::{Manager, ResourceId, Webview};
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Offer {
    rid: ResourceId,
    current_version: String,
    version: String,
    raw_json: Value,
}

fn stable_manifest(raw: &Value) -> bool {
    raw.is_object()
        && raw
            .get("channel")
            .map_or(true, |channel| channel.as_str() == Some("stable"))
        && raw
            .get("prerelease")
            .map_or(true, |flag| flag.as_bool() == Some(false))
}

fn signed_payload_hint(url: &tauri::Url, signature: &str) -> bool {
    url.scheme() == "https"
        && url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && !signature.trim().is_empty()
}

#[tauri::command]
pub(crate) async fn check_stable_desktop_update(webview: Webview) -> Result<Option<Offer>, String> {
    if webview.label() != "main" {
        return Err("Open the main window to check for updates.".into());
    }
    let updater = webview
        .updater_builder()
        .timeout(std::time::Duration::from_secs(15))
        .version_comparator(|current, remote| {
            remote.version.pre.is_empty() && remote.version.cmp_precedence(&current).is_gt()
        })
        .build()
        .map_err(|_| "The desktop update configuration is unavailable.")?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|_| "The stable release feed could not be checked.")?
    else {
        return Ok(None);
    };
    if !stable_manifest(&update.raw_json) {
        return Ok(None);
    }
    if !signed_payload_hint(&update.download_url, &update.signature) {
        return Err("The update requires a secure download address and signature.".into());
    }
    // Do not send download URLs or signed request parameters to JavaScript.
    // Tauri owns the resource and verifies the binary signature on download.
    let current_version = update.current_version.clone();
    let version = update.version.clone();
    let mut raw_json = serde_json::json!({});
    for key in ["channel", "prerelease"] {
        if let Some(field) = update.raw_json.get(key) {
            raw_json[key] = field.clone();
        }
    }
    let rid = webview.resources_table().add(update);
    Ok(Some(Offer {
        rid,
        current_version,
        version,
        raw_json,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn accepts_legacy_stable_and_rejects_ambiguous_metadata() {
        assert!(stable_manifest(&json!({})));
        assert!(stable_manifest(
            &json!({"channel":"stable", "prerelease":false})
        ));
        for manifest in [
            json!(null),
            json!([]),
            json!({"channel":null}),
            json!({"channel":"preview"}),
            json!({"prerelease":true}),
            json!({"prerelease":"false"}),
            json!({"channel":"Stable"}),
        ] {
            assert!(!stable_manifest(&manifest));
        }
    }

    #[test]
    fn rejects_insecure_or_unsigned_payload_hints() {
        let staging = tauri::Url::parse("https://127.0.0.1:9238/candidate-setup.exe").unwrap();
        assert!(signed_payload_hint(&staging, "fixture"));
        assert!(!signed_payload_hint(&staging, "   "));
        for url in [
            "file:///C:/setup.exe",
            "http://example.org/setup.exe",
            "https://user@example.org/setup.exe",
        ] {
            assert!(!signed_payload_hint(
                &tauri::Url::parse(url).unwrap(),
                "fixture"
            ));
        }
    }

    #[test]
    fn no_generic_update_check_or_combined_install_permission() {
        let manifest: Value =
            serde_json::from_str(include_str!("../capabilities/desktop.json")).unwrap();
        assert_eq!(manifest["windows"], json!(["main"]));
        assert_eq!(
            manifest["permissions"],
            json!(["updater:allow-download", "updater:allow-install"])
        );
    }
}
