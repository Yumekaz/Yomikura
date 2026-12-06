import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useHref, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowRight, BookOpen, Check, CheckCircle2, Download, ExternalLink, HardDrive, Laptop, Link2, Loader2, Monitor, Play, Puzzle, Search, Server, WifiOff } from "lucide-react";
import { BrandLogo, ReadingSpirit } from "../../components/Brand";
import { DesktopDownloadLink } from "../../components/onboarding/DesktopDownloadLink";
import { DEFAULT_SERVER_BASE_URL, validateServerBaseUrl } from "../../config/server";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useTranslation } from "../../hooks/useTranslation";
import { browserSetupCopy, type GuideMessages } from "./browserSetupCopy";
import "./browserSetup.css";

const SUWAYOMI_DOWNLOADS = "https://github.com/Suwayomi/Suwayomi-Server/releases/latest";
const SUWAYOMI_INSTALL = "https://github.com/Suwayomi/Suwayomi-Server#downloading-and-running-the-app";
const SUWAYOMI_CONFIG = "https://github.com/Suwayomi/Suwayomi-Server/wiki/Configuring-Suwayomi%E2%80%90Server";
type ConnectionFeedback = { message: string } | { key: "setup_success" | "setup_failed"; address: string };

function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="yomi-guide-text-link">{children}<ExternalLink aria-hidden="true" /></a>;
}

/** Explanatory diagrams are deliberately illustrative, not disabled controls. */
function Diagram({ label, children }: { label: string; children: ReactNode }) {
  return <figure className="yomi-guide-diagram" aria-label={label}>
    <div className="yomi-guide-window-top" aria-hidden="true"><span /><span /><span /></div>
    {children}
    <figcaption>{label}</figcaption>
  </figure>;
}

export default function BrowserSetupPage() {
  const { t, language } = useTranslation();
  const guide = useQuery({ queryKey: ["setup-guide", language], queryFn: () => browserSetupCopy(language), staleTime: Infinity });
  if (!guide.data) return <div className="yomi-setup-guide" role="status" aria-busy="true"><h1>{t("setup_title")}</h1><p>{t("load_guide")}</p></div>;
  return <BrowserSetupGuide copy={guide.data.copy} guideLanguage={guide.data.language} />;
}

function BrowserSetupGuide({ copy, guideLanguage }: { copy: GuideMessages; guideLanguage: string }) {
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const guideHref = useHref("/setup");
  const connectionStatus = useSettingsStore((state) => state.connectionStatus);
  const serverBaseUrl = useSettingsStore((state) => state.serverBaseUrl);
  const mockMode = useSettingsStore((state) => state.mockMode);
  const [address, setAddress] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [feedback, setFeedback] = useState<ConnectionFeedback | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const connected = !mockMode && connectionStatus === "connected";
  let visibleFeedback = feedback;
  if (feedback && "key" in feedback) {
    const currentAddress = validateServerBaseUrl(serverBaseUrl);
    const reachedRequestedLibrary = connected && currentAddress.valid && currentAddress.normalizedUrl === feedback.address;
    if ((feedback.key === "setup_success") !== reachedRequestedLibrary) visibleFeedback = null;
  }

  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateServerBaseUrl(address);
    if (!validation.valid) { setFeedback({ message: validation.message }); return; }
    setConnecting(true); setFeedback(null);
    // Keep the old profile (especially a managed desktop library) intact.
    // Connecting explicitly establishes the backend identity through the same
    // path as onboarding; the guide never installs or trusts a source itself.
    const settings = useSettingsStore.getState();
    settings.setMockMode(false);
    const existing = settings.profiles.find((profile) => {
      const value = validateServerBaseUrl(profile.url);
      return value.valid && value.normalizedUrl === validation.normalizedUrl;
    });
    if (!existing) settings.addProfile("Browser library", validation.normalizedUrl);
    else if (existing.id !== settings.activeProfileId) settings.setActiveProfileId(existing.id);
    const ok = await useSettingsStore.getState().testConnection();
    if (!mounted.current) return;
    setConnecting(false);
    if (ok) setShowDetails(false);
    setFeedback({ key: ok ? "setup_success" : "setup_failed", address: validation.normalizedUrl });
  };

  return <div className="yomi-setup-guide">
    <header className="yomi-guide-heading">
      <div><span className="yomi-eyebrow" lang={guideLanguage}>{copy.eyebrow}</span><h1>{t("setup_title")}</h1><p>{t("setup_intro")}</p></div>
      <Link to="/library" className="yomi-button yomi-button-secondary">{t("back_to_library")}<ArrowRight aria-hidden="true" /></Link>
    </header>

    <div className="yomi-guide-paths" lang={guideLanguage}>
      <section className="yomi-guide-desktop" aria-labelledby="guide-desktop-title">
        <div className="yomi-guide-recommendation"><Laptop aria-hidden="true" /><span>{copy.recommendation}</span></div>
        <h2 id="guide-desktop-title">{copy.desktopTitle}</h2>
        <p>{copy.desktopBody}</p>
        <div lang={language}><DesktopDownloadLink /></div>
        <ReadingSpirit mood="resting" className="yomi-guide-spirit" />
      </section>
      <section className="yomi-guide-browser" aria-labelledby="guide-browser-title">
        <Monitor aria-hidden="true" /><h2 id="guide-browser-title">{copy.browserTitle}</h2>
        <p>{copy.browserBody}</p>
        <a href={guideHref + "#guide-install"} className="yomi-button yomi-button-secondary">{copy.startGuide}<ArrowDown aria-hidden="true" /></a>
        <a href={guideHref + "#guide-connect"} className="yomi-guide-text-link">{copy.hasServer}<Link2 aria-hidden="true" /></a>
      </section>
    </div>

    <nav lang={guideLanguage} className="yomi-guide-steps-nav" aria-label={copy.steps}>
      {[[ "guide-install", copy.install ], [ "guide-connect", copy.connect ], [ "guide-sources", copy.sources ], [ "guide-read", copy.read ]].map(([id, name], index) => <a key={id} href={`#${id}`}><span>{index + 1}</span>{name}</a>)}
    </nav>

    <ol className="yomi-guide-steps" lang={guideLanguage}>
      <li id="guide-install" className="yomi-guide-step">
        <div className="yomi-guide-step-copy">
          <span className="yomi-guide-step-number" aria-hidden="true">01</span>
          <h2>{copy.installTitle}</h2>
          <p>{copy.installAssets}</p>
          <p>{copy.installWindows}</p>
          <div className="yomi-guide-actions">
            <OutsideLink href={SUWAYOMI_DOWNLOADS}>{copy.download}</OutsideLink>
            <OutsideLink href={SUWAYOMI_INSTALL}>{copy.platform}</OutsideLink>
          </div>
          <details>
            <summary>{copy.whichDownload}</summary>
            <p>{copy.packages}</p>
            <p>{copy.publisher}</p>
            <p>{copy.folder}</p>
            <p>{copy.matchingPackages}</p>
            <OutsideLink href={SUWAYOMI_INSTALL}>{copy.installGuide}</OutsideLink>
          </details>
        </div>
        <Diagram label={copy.running}>
          <div className="yomi-guide-install-visual">
            <div className="yomi-guide-archive"><Download aria-hidden="true" /><span>{copy.bundle}</span><small>{copy.yourVersion}</small></div>
            <ArrowDown aria-hidden="true" />
            <div className="yomi-guide-server"><Server aria-hidden="true" /><div><strong>Suwayomi</strong><span><Check aria-hidden="true" />{copy.serverRunning}</span></div><Play aria-hidden="true" /></div>
          </div>
        </Diagram>
      </li>

      <li id="guide-connect" className="yomi-guide-step">
        <div className="yomi-guide-step-copy">
          <span className="yomi-guide-step-number" aria-hidden="true">02</span>
          <h2 lang={language}>{t("setup_connect_title")}</h2>
          <p>{copy.copyAddress}</p><p>{copy.suggestAddress}</p>
          {connected && <div className="yomi-guide-connected" role="status" lang={language}>
            <CheckCircle2 aria-hidden="true" /><span>{t("setup_connected")}</span>
            <button type="button" className="yomi-guide-text-link" onClick={() => setShowDetails((value) => !value)} aria-expanded={showDetails}>{t("setup_connect_another")}</button>
          </div>}
          {(!connected || showDetails) && <form noValidate onSubmit={(event) => void connect(event)} className="yomi-guide-connect-form" lang={language}>
            <label htmlFor="guide-library-address">{t("setup_address")}</label>
            <input id="guide-library-address" className="yomi-field" type="url" autoComplete="off" spellCheck={false} required value={address} onChange={(event) => { setAddress(event.target.value); setShowDetails(true); setFeedback(null); }} placeholder={t("setup_address_placeholder")} aria-describedby="guide-address-hint" aria-invalid={!!visibleFeedback && "message" in visibleFeedback || undefined} disabled={connecting} />
            <span id="guide-address-hint" lang={guideLanguage}>{copy.onThisComputer} <button type="button" className="yomi-guide-text-link" disabled={connecting} onClick={() => { setAddress(DEFAULT_SERVER_BASE_URL); setShowDetails(true); setFeedback(null); }}>{copy.usualAddress}</button></span>
            <button type="submit" className="yomi-button yomi-button-primary" disabled={connecting}>{connecting ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Link2 aria-hidden="true" />}{t(connecting ? "testing_connection" : "setup_connect")}</button>
          </form>}
          {visibleFeedback && <p className="yomi-guide-feedback" role={"key" in visibleFeedback && visibleFeedback.key === "setup_success" ? "status" : "alert"} lang={"message" in visibleFeedback ? guideLanguage : language}>{"message" in visibleFeedback ? guideLanguage === "en" ? visibleFeedback.message : copy.invalidAddress : t(visibleFeedback.key)}</p>}
          <details><summary>{copy.localOnly}</summary><p>{copy.localBinding}</p></details>
          <details>
            <summary>{copy.remote}</summary>
            <p><strong>{copy.localhostLead}</strong> {copy.localhost}</p><p>{copy.hosted}</p><p>{copy.signIn}</p>
            <div className="yomi-guide-actions"><Link lang={language} to="/settings/connection" className="yomi-guide-text-link">{t("connection_settings")}</Link><OutsideLink href={SUWAYOMI_CONFIG}>{copy.officialSettings}</OutsideLink></div>
          </details>
        </div>
        <Diagram label={copy.oneLibrary}>
          <div className="yomi-guide-connection-visual">
            <div><Server aria-hidden="true" /><strong>Suwayomi</strong><span>{copy.yourBooks}</span></div>
            <div className="yomi-guide-connection-line" aria-hidden="true"><span /><ArrowRight /></div>
            <div><BrandLogo /><strong>Yomikura</strong><span>{copy.yourRoom}</span></div>
          </div>
          <div className="yomi-guide-address-example"><Link2 aria-hidden="true" /><code>{DEFAULT_SERVER_BASE_URL}</code><span>{copy.addressExample}</span></div>
        </Diagram>
      </li>

      <li id="guide-sources" className="yomi-guide-step">
        <div className="yomi-guide-step-copy">
          <span className="yomi-guide-step-number" aria-hidden="true">03</span>
          <h2>{copy.sourcesTitle}</h2><p>{copy.sourceSteps}</p><p>{copy.extensionInfo}</p>
          <div className="yomi-guide-actions">{connected ? <>
            <Link to="/browse/extension-repos" className="yomi-button yomi-button-secondary">{copy.chooseStore}<Puzzle aria-hidden="true" /></Link>
            <Link to="/extensions" className="yomi-guide-text-link">{copy.browseExtensions}<ArrowRight aria-hidden="true" /></Link>
          </> : <a className="yomi-guide-text-link" href={guideHref + "#guide-connect"}>{copy.connectFirst}<ArrowRight aria-hidden="true" /></a>}</div>
          <details><summary>{copy.sourceProblem}</summary><p>{copy.sourceHelp}</p></details>
        </div>
        <Diagram label={copy.sourceDiagram}><div className="yomi-guide-source-visual">
          <div><Puzzle aria-hidden="true" /><span>{copy.trustedStore}</span><small>{copy.reviewPublisher}</small></div>
          <ArrowDown aria-hidden="true" /><div><BookOpen aria-hidden="true" /><span>{copy.chosenSource}</span><span className="yomi-guide-example-label">{copy.install}</span></div>
        </div></Diagram>
      </li>

      <li id="guide-read" className="yomi-guide-step">
        <div className="yomi-guide-step-copy">
          <span className="yomi-guide-step-number" aria-hidden="true">04</span>
          <h2>{copy.readTitle}</h2><p>{copy.openChapter}</p><p>{copy.resume}</p>
          <div className="yomi-guide-actions">{connected
            ? <button lang={language} type="button" className="yomi-button yomi-button-primary" onClick={() => navigate("/browse/sources")}>{t("discover_books")}<ArrowRight aria-hidden="true" /></button>
            : <a className="yomi-guide-text-link" href={guideHref + "#guide-connect"}>{copy.connectDiscover}<ArrowRight aria-hidden="true" /></a>}
          </div>
        </div>
        <Diagram label={copy.nextChapter}><div className="yomi-guide-shelf-visual" aria-hidden="true"><Search /><span>{copy.findStory}</span><div className="yomi-guide-mini-books"><i /><i /><i /></div><div className="yomi-guide-reading-card"><BookOpen /><span>{copy.continue}</span><ArrowRight /></div></div></Diagram>
      </li>
    </ol>

    <section lang={guideLanguage} className="yomi-guide-keep" aria-labelledby="guide-keep-title">
      <div><HardDrive aria-hidden="true" /><h2 id="guide-keep-title">{copy.storageTitle}</h2></div>
      <dl>
        <div><dt>{copy.serverStorage}</dt><dd>{copy.serverStorageHelp}</dd></div>
        <div><dt>{copy.preferences}</dt><dd>{copy.preferencesHelp}</dd></div>
        <div><dt>{copy.offline}</dt><dd>{copy.offlineHelp}</dd></div>
      </dl>
    </section>
    <section lang={guideLanguage} className="yomi-guide-help" aria-labelledby="guide-help-title">
      <WifiOff aria-hidden="true" /><div><h2 id="guide-help-title">{copy.helpTitle}</h2><p>{copy.help}</p><OutsideLink href="https://github.com/Suwayomi/Suwayomi-Server/wiki/Troubleshooting">{copy.troubleshooting}</OutsideLink></div>
    </section>
    <footer className="yomi-guide-footer"><BrandLogo /><span lang={guideLanguage}>{copy.footer}</span><Link to="/settings/connection" className="yomi-guide-text-link">{t("connection_settings")}<ArrowRight aria-hidden="true" /></Link></footer>
  </div>;
}
