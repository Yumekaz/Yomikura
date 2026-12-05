import { AlertTriangle, BookOpen, Compass, RotateCcw, Settings } from "lucide-react";
import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { getSourceRecoveryHints, SourceProblem } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import type { TranslationKey } from "../../locales/translations";

const SourceSignIn = lazy(() => import("./SourceSignIn"));

const guidance: Record<SourceProblem["kind"], TranslationKey> = {
  dns: "recovery_dns", cloudflare: "recovery_protection", "access-denied": "recovery_protection",
  "source-down": "recovery_source_down", unknown: "recovery_source_down",
  "source-missing": "recovery_missing", "rate-limit": "recovery_wait", timeout: "recovery_wait",
  "not-found": "recovery_not_found", certificate: "recovery_certificate",
  "browser-runtime": "recovery_embedded_browser", "app-network": "library_check_connection",
};

type SourceRecoveryPanelProps = {
  problem?: SourceProblem | null;
  title?: string;
  detail?: string;
  sourceName?: string | null;
  sourceId?: unknown;
  searchedTitle?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
};

export function SourceRecoveryPanel({
  problem,
  title,
  detail,
  sourceName,
  sourceId,
  searchedTitle,
  onRetry,
  retryLabel,
  className = "",
}: SourceRecoveryPanelProps) {
  const { t, language } = useTranslation();
  const heading = title || (language === "en" && problem?.title) || t(problem?.kind === "app-network" ? "library_unreachable" : "source_recover");
  const body = detail || (language === "en" && problem?.detail) || t(guidance[problem?.kind ?? "unknown"]);
  const hints = language === "en" ? getSourceRecoveryHints(problem)
    : problem?.kind === "app-network" ? [t("library_check_connection"), t("read_saved_chapters")]
    : [detail && problem ? t(guidance[problem.kind]) : t("recovery_other_source"), t("recovery_check_server")];
  const missingSource = problem?.kind === "source-missing";

  return (
    <section
      className={`yomi-content-surface mx-auto flex w-full max-w-2xl flex-col items-center rounded-lg p-5 text-center ${className}`}
      role="alert"
      aria-live="polite"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-md bg-yomi-jade/10 text-yomi-jade">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <p className="mt-4 text-lg font-semibold text-slate-100">{heading}</p>
      <p className="mt-3 text-sm leading-6 text-slate-400">{body}</p>

      {(sourceName || searchedTitle) && (
        <p className="mt-3 text-xs uppercase tracking-wide text-slate-400">
          {sourceName ? t("source_name", { name: sourceName }) : ""}
          {sourceName && searchedTitle ? " | " : ""}
          {searchedTitle ? t("source_title", { title: searchedTitle }) : ""}
        </p>
      )}

      <div className="mt-5 w-full rounded-md border border-white/10 bg-ink-950/60 p-4 text-left">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("source_next")}</p>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-300">
          {hints.map((hint) => (
            <li key={hint} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-yomi-jade" />
              <span>{hint}</span>
            </li>
          ))}
        </ul>
      </div>

      {sourceId && problem?.kind === "access-denied" ? (
        <Suspense fallback={null}><SourceSignIn sourceId={sourceId} /></Suspense>
      ) : null}

      <div className="mt-5 flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
        {onRetry && (
          <button
            onClick={onRetry}
            className="yomi-button yomi-button-primary justify-center"
          >
            <RotateCcw className="h-4 w-4" />
            {retryLabel ?? t("retry")}
          </button>
        )}
        <Link
          to={problem?.kind === "app-network" ? "/downloads" : "/browse"}
          className="yomi-button yomi-button-secondary justify-center"
        >
          {problem?.kind === "app-network" ? <BookOpen className="h-4 w-4" /> : <Compass className="h-4 w-4" />}
          {t(problem?.kind === "app-network" ? "read_saved_chapters" : "alternate_sources")}
        </Link>
        <Link
          to={missingSource ? "/extensions" : "/settings/connection"}
          className="yomi-button yomi-button-secondary justify-center"
        >
          <Settings className="h-4 w-4" />
          {t(missingSource ? "open_extensions" : "connection_settings")}
        </Link>
      </div>
    </section>
  );
}
