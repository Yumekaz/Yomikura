# Security & Trust Boundaries

Yomikura is a client shell (browser, PWA, or Tauri desktop). This document outlines trust boundaries and data policies.

## Trust Boundaries

1. **Yomikura UI (MIT):** Rendering, reader UX, local preferences, optional desktop onboarding (storage picker, updater UI).
2. **Suwayomi Server (MPL-2.0):** Extension execution, catalog access, library database, downloads, progress. Runs locally in desktop mode or on a server you configure.
3. **Extension Stores (user-added):** Third-party signed store descriptors; Suwayomi resolves the catalogue and reports publisher/signing metadata before extensions are installed.

The Yomikura UI does not execute extension APKs or scrape content providers directly.

## Connection Security

- Accepts `http://localhost`, LAN IPs, or HTTPS for Suwayomi URLs. Explicitly rejects unsupported schemes, embedded credentials, query strings, and fragments before connection testing.
- Desktop connects to protected remote libraries over HTTPS. Basic Auth, Simple Login and UI Login use a native session. The webview retains an opaque handle for subsequent requests.
- Browser and PWA users can sign in through their server for cookie-based access. Built-in UI Login requires the same secure origin as the library, including a secure loopback development context. It supports a configured reverse-proxy path. Cross-origin connections depend on browser and server policy.
- Yomikura keeps UI Login tokens in memory only. Sign-out, profile changes and reloads end the local login. Browser-managed cookies and password manager entries have their own lifetime. Signing out does not erase offline copies, notes or pending changes. Use separate OS or browser profiles on a shared device.
- Server profile exports contain names, addresses and IDs. Addresses may disclose private hostnames. Review a file before sharing it. The managed desktop profile stays in place when replacing remote profiles.
- NSFW metadata filtering based on extension index flags.

## Data Storage

| Data | Location |
|------|----------|
| UI settings | Browser storage or desktop app persisted state |
| Offline chapter cache | Verified local cache in Desktop mode; website downloads remain on the configured Suwayomi server |
| Library & extensions | Suwayomi data directory (desktop) or remote server |

**No Yomikura project telemetry.** Server profiles and reading data stay on your devices/servers.

## Desktop-Specific Notes

- Local Suwayomi binds to loopback by default during onboarding.
- JRE and Suwayomi JAR downloads use HTTPS to official release endpoints.
- Users choose the data directory; portable mode stores data beside the app.
- Managed local storage disables Suwayomi's fallback browser auto-open and uses the Windows trusted-root store for Suwayomi HTTPS requests.
