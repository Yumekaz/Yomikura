import { useEffect, useRef, useState, type FormEvent } from "react";
import { clearDesktopAuth, hasDesktopAuth, signInToDesktop, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { validateServerBaseUrl } from "../../config/server";
import { hostedLoginAllowed } from "../../api/suwayomi/hostedLogin";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";

export default function DesktopSignIn({ profileId, address, connected }: { profileId: string; address: string; connected?: () => void }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const signedIn = !working && hasDesktopAuth(address);

  const panel = useRef<HTMLDetailsElement>(null);
  const revision = useDesktopAuthRevision();
  useEffect(() => {
    if (panel.current && (signedIn || connected || location.hash === "#library-login" ||
        /sign in again/i.test(useSettingsStore.getState().errorMessage ?? ""))) panel.current.open = true;
  }, [revision, signedIn, connected]);
  const native = isTauri();
  const validated = validateServerBaseUrl(address);
  const canSignIn = validated.valid && (native ? validated.normalizedUrl.startsWith("https://") : hostedLoginAllowed(validated.normalizedUrl));
  const [uiLogin,setUiLogin] = useState(!native);
  if (!validated.valid || !canSignIn && native) return null;

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setError("");
    setWorking(true);
    form.reset();
    try {
      if (await signInToDesktop(profileId, address, String(fields.get("username") ?? ""), String(fields.get("password") ?? ""), uiLogin)) connected?.();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Sign-in failed. Try again.");
    } finally {
      setWorking(false);
    }
  }

  return <details id="library-login" className="yomi-setup-options mt-4" ref={panel}>
    <summary id="library-login-summary">Sign in to a protected library</summary>
    {!connected && <p className="break-all">{address}</p>}
    {!native && !signedIn && <p>For Basic or Simple Login, <a href={address.replace(/\/+$/, "") + "/"} target="_blank" rel="noreferrer" className="underline">open Suwayomi</a>, sign in there, then retry the connection here.</p>}
    {!canSignIn ? <p>For UI Login, open Yomikura on the same HTTPS origin as Suwayomi.</p> : signedIn ? <div>
      <p>Signed in for this library. A server timeout, profile switch, reload, or app restart may require signing in again.</p>
      <button type="button" className="yomi-button yomi-button-secondary" onClick={() => {
        clearDesktopAuth();
        void useSettingsStore.getState().testConnection();
      }}>Sign out of Suwayomi</button>
    </div> : <form onSubmit={signIn} className="space-y-3">
      {native && <label className="block">Server login mode
        <select className="yomi-field mt-1 w-full" value={uiLogin ? "ui" : "legacy"} disabled={working} onChange={e => setUiLogin(e.target.value === "ui")}>
          <option value="legacy">Simple Login or Basic Auth</option>
          <option value="ui">UI Login</option>
        </select>
      </label>}
      <p>{uiLogin ? "For UI Login, sign in below. Reloading or switching profiles signs you out. Saved chapters stay on this device." : "Use your Suwayomi username and password over HTTPS."}</p>
      <label className="block">Server username<input className="yomi-field mt-1 w-full" name="username" autoComplete="username" required maxLength={256} /></label>
      <label className="block">Server password<input className="yomi-field mt-1 w-full" name="password" type="password" autoComplete="current-password" required maxLength={1024} /></label>
      <button type="submit" className="yomi-button yomi-button-secondary" disabled={working}>{working ? "Signing in…" : "Sign in to Suwayomi"}</button>
      {error && <p role="alert">{error}</p>}
    </form>}
  </details>;
}
