import type { SpreadPage } from "./spreadExport";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Download, Image, MoreHorizontal, RotateCw } from "lucide-react";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { useTranslation } from "../../hooks/useTranslation";
import type { MessageValues, TranslationKey } from "../../locales/translations";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import type { ReaderChapter } from "./readerChapter";
import { buildSuwayomiPageUrl, resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { assertExportBackend, downloadExport, nativeExport, rasterizeNativeSvg, readExportPage, safeExportName } from "./readerExport";
import type { ArchivePage } from "./pageArchive";

const ReaderImagePreview = lazy(() => import("./ReaderImagePreview"));

export function pageImageFilename(title: string, page: number, mime: string) {
  const clean = safeExportName(title);
  const extension = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/svg+xml": "svg" } as Record<string, string>)[mime.split(";")[0]] ?? "img";
  return `${clean} - Page ${Math.max(1, Math.floor(page))}.${extension}`;
}
export function ReaderPageTools({ syncControls,ownerProfile, spread, open, onToggle, onClose, url, title, page, onRotate, chapter, backend: target }: { syncControls?:React.ReactNode; ownerProfile?: string; spread?: SpreadPage[]; open: boolean; onToggle: () => void; onClose: () => void; url: string; title: string; page: number; onRotate: () => void; chapter: ReaderChapter; backend: ProgressBackend }) {
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const { t, language } = useTranslation();
  const { notify } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ key: TranslationKey; values?: MessageValues }>();
  const [preview, setPreview] = useState<{ file: File; page: number }>();
  const profile = useSettingsStore(state => state.activeProfileId);
  const backend = { ...target, exportProfile: ownerProfile ?? profile };
  const folders = useSettingsStore((state) => state.experience.reader.exportTitleFolders), controller = useRef<AbortController>();
  useLayoutEffect(() => { if (!open) controller.current?.abort(); return () => controller.current?.abort(); }, [open, backend.key, backend.libraryId, profile]);
  useEffect(() => setPreview(undefined), [backend.key, backend.libraryId, profile]);
  useEffect(() => { if (!open) return; const outside = (event: PointerEvent) => { if (!(event.target as Element).closest("[data-yomi-confirm]") && !root.current?.contains(event.target as Node)) onClose(); }; document.addEventListener("pointerdown", outside); return () => document.removeEventListener("pointerdown", outside); }, [open, onClose]);
  useLayoutEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({preventScroll:true});
  }, [open, busy]);
  const openImage = async () => {
    const abort = new AbortController();
    controller.current?.abort();
    controller.current = abort;
    setBusy(true);
    setProgress({ key: "reader_opening_page" });
    try {
      const blob = await readExportPage(url, backend, abort.signal);
      assertExportBackend(backend, abort.signal);
      setPreview({ file: new File([blob], pageImageFilename(title, page, blob.type), { type: blob.type }), page });
      onClose();
    } catch (error) {
      if (!abort.signal.aborted) notify(language === "en" && error instanceof Error ? error.message : t("reader_open_page_failed"), "error");
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };
  const save = async (archive: boolean, includeDetails = false, original: SpreadPage = {url,page}, joined = false) => {
    const abort = new AbortController(); controller.current?.abort(); controller.current = abort; setBusy(true);
    try {
      const native = isTauri(), urls = archive ? chapter.pages.map((source, index) => backend.isDemo ? resolveBackendUrl(backend.serverBaseUrl, source) : buildSuwayomiPageUrl({ serverBaseUrl: backend.serverBaseUrl, mangaId: chapter.mangaId, chapterSourceOrder: chapter.sourceOrder, pageIndex: index })) : [original.url];
      const pages: ArchivePage[] = []; let bytes = 0;
      if (joined && spread) {
        setProgress({key:"reader_preparing_pages", values:{count:2,total:2}});
        const { joinSpread } = await import("./spreadExport");
        const blob = await joinSpread(spread,backend,abort.signal);
        const range = spread.map(p => p.page).sort((a,b) => a-b).join("-");
        pages.push({name: safeExportName(chapter.name) + " - Pages " + range + ".png", blob});
      } else for (let index = 0; index < urls.length; index++) {
        setProgress({ key: "reader_preparing_pages", values: { count: index + 1, total: urls.length } });
        let blob = await readExportPage(urls[index], backend, abort.signal); if (native) blob = await rasterizeNativeSvg(blob);
        bytes += blob.size; if (bytes > 128 * 1024 * 1024) { notify(t("reader_export_too_large"), "error"); return; }
        const filename = pageImageFilename(native ? chapter.name : title, archive ? index + 1 : original.page, blob.type), extension = filename.split(".").pop()!;
        pages.push({ name: archive ? `${String(index + 1).padStart(4, "0")}.${extension}` : filename, blob });
      }
      assertExportBackend(backend, abort.signal);
      let { blob, name } = pages[0];
      if (archive) {
        setProgress({ key: "reader_preparing_archive" });
        const { createPageArchive, portableChapterNumber } = await import("./pageArchive");
        const number = includeDetails ? portableChapterNumber(chapter.chapterNumber) : undefined;
        blob = await createPageArchive(pages, abort.signal,
          includeDetails ? { title: chapter.name, series: title, number, uploadDate: chapter.uploadDate } : undefined);
        const prefix = number ? `Ch. ${number} - ` : "";
        name = `${safeExportName(`${prefix}${title} - ${chapter.name}`, 150)}.cbz`;
      }
      setProgress({ key: "reader_saving_export" });
      if (native) { if (!await nativeExport(blob, name, folders ? safeExportName(title) : null, archive, backend, abort.signal)) { notify(t("reader_export_cancelled"), "info"); return; } }
      else { assertExportBackend(backend, abort.signal); downloadExport(blob, name); }
      onClose(); trigger.current?.focus({preventScroll:true}); notify(t(native ? "reader_export_verified" : archive ? "reader_chapter_download_sent" : "reader_page_download_sent"), "success");
    } catch (error) { notify(abort.signal.aborted ? t("reader_export_cancelled") : language === "en" && error instanceof Error ? error.message : t("reader_export_failed"), abort.signal.aborted ? "info" : "error"); }
    finally { setBusy(false); setProgress(undefined); }
  };
  return <div ref={root} className="yomi-reader-page-tools">
    <button ref={trigger} type="button" className="yomi-icon-button" aria-label={t("reader_page_actions")} aria-haspopup="menu" aria-expanded={open} onClick={onToggle}><MoreHorizontal /></button>
    {open && <div ref={menu} role="menu" aria-label={t("reader_page_actions_for", { page })} className="yomi-context-menu" onKeyDown={(event) => {
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),a")];
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); onClose(); trigger.current?.focus();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const current = items.indexOf(document.activeElement as HTMLElement);
        items[(current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    }}>
      <span className="yomi-reader-menu-label">{t("page_number", { page })}</span>
      {!busy && syncControls}
      {spread ? <>
        {spread.map(p => <button role="menuitem" type="button" key={p.page} disabled={busy} onClick={() => void save(false,false,p)}>
          <Download aria-hidden="true" />Save page {p.page}</button>)}
        <button role="menuitem" type="button" disabled={busy} onClick={() => void save(false,false,undefined,true)}>
          <Download aria-hidden="true" />Save spread as PNG</button>
      </> : <button role="menuitem" type="button" disabled={!url || busy} onClick={() => void save(false)}><Download aria-hidden="true" />{t("reader_save_page")}</button>}
      <button role="menuitem" type="button" disabled={!chapter.pages.length || busy} onClick={() => void save(true)}><Download aria-hidden="true" />{t("reader_export_cbz")}</button>
      <button role="menuitem" type="button" disabled={!chapter.pages.length || busy} onClick={() => void save(true, true)}><Download aria-hidden="true" />{t("reader_export_cbz_details")}</button>
      {busy && <><span role="status" className="yomi-reader-menu-label">{progress && t(progress.key, progress.values)}</span><button role="menuitem" type="button" onClick={() => controller.current?.abort()}>{t(progress?.key === "reader_opening_page" ? "reader_cancel_opening" : "reader_cancel_export")}</button></>}
      <button role="menuitem" type="button" disabled={busy} onClick={() => { onRotate(); onClose(); }}><RotateCw aria-hidden="true" />{t("reader_rotate_clockwise")}</button>
      <button role="menuitem" type="button" disabled={!url || busy} onClick={() => void openImage()}><Image aria-hidden="true" />{t("reader_open_page_image")}</button>
    </div>}
    {preview && <Suspense fallback={null}>
      <ReaderImagePreview file={preview.file} page={preview.page} onClose={() => {
        setPreview(undefined);
        requestAnimationFrame(() => trigger.current?.focus());
      }} />
    </Suspense>}
  </div>;
}
