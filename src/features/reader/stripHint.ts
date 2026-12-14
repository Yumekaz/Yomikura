import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { getProgressHead, writeStripHint, type ProgressHead } from "../../api/suwayomi/progressStorage";
import { isCurrentProgressBackend } from "../../api/suwayomi/progressSync";
import { useSettingsStore } from "../../stores/useSettingsStore";
import type { ReaderChapter } from "./readerChapter";

function allowed(backend: ProgressBackend) {
  return (backend.isDemo || !!backend.libraryId) && isCurrentProgressBackend(backend)
    && !useSettingsStore.getState().experience.incognito;
}

// Never retain provider URLs, file paths, or query tokens in a position hint.
const hashes = new WeakMap<ReaderChapter, Promise<string>>();
async function fingerprint(backend: ProgressBackend, chapter: ReaderChapter) {
  let hash = hashes.get(chapter);
  if (!hash) {
    const bytes = new TextEncoder().encode(JSON.stringify([backend.key, backend.libraryId,
      chapter.mangaId, chapter.mangaTitle, chapter.id, chapter.name, chapter.chapterNumber,
      chapter.sourceOrder, chapter.localPath, chapter.uploadDate, chapter.pages]));
    hash = crypto.subtle.digest("SHA-256", bytes).then(buffer => Array.from(new Uint8Array(buffer)).join("."));
    hashes.set(chapter, hash);
  }
  return hash;
}

export function compatibleHint(head: ProgressHead | undefined, chapter: ReaderChapter, hash: string) {
  const hint = head?.stripHint;
  if (!head || !hint || hint.hash !== hash || hint.page !== chapter.lastPageRead ||
      head.patch.lastPageRead !== hint.page || head.epoch !== chapter.progressEpoch ||
      head.hideHistory || head.patch.isRead || chapter.isRead || chapter.syncedPosition || chapter.syncConflict ||
      hint.sequence !== head.sequence || hint.revision !== (head.stripRevision ?? 0) ||
      !Number.isFinite(hint.fraction) || hint.fraction <= 0 || hint.fraction >= 1) return;
  const acknowledged = head.lastAcknowledged?.lastReadAt;
  if (chapter.remoteTime != null && acknowledged != null && chapter.remoteTime > acknowledged) return;
  return hint;
}

export async function withStripHint(backend: ProgressBackend, chapter: ReaderChapter) {
  if (!allowed(backend)) return chapter;
  try {
    const hash = await fingerprint(backend, chapter);
    const head = await getProgressHead(backend, chapter.id);
    if (!head?.stripHint || (head.libraryId ?? undefined) !== backend.libraryId) return chapter;
    const hint = compatibleHint(head, chapter, hash);
    if (hint && allowed(backend)) return Object.assign(chapter, { stripHint: hint });
  } catch { /* Optional hint unavailable. Use authoritative page progress. */ }
  return chapter;
}

export function stripRecorder(backend: ProgressBackend, chapter: ReaderChapter, page: number,
                              version: Promise<Pick<ProgressHead, "sequence" | "stripRevision"> | undefined>) {
  let last = -1, timer: ReturnType<typeof setTimeout> | undefined;
  let written = 0, sampled = 0;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (last < 0 || !allowed(backend)) return;
    const fraction = last;
    const stamp = written = sampled;
    void Promise.all([version, fingerprint(backend, chapter)]).then(([head, hash]) => {
      if (!head || !allowed(backend)) return;
      return writeStripHint(backend, chapter.id, {
        epoch: chapter.progressEpoch, sequence: head.sequence, revision: head.stripRevision ?? 0, hash, page, fraction, stamp,
      }, () => allowed(backend));
    }).catch(() => { /* Storage failure must never block reading or progress. */ });
  };
  return {
    sample(value: number) {
      const next = Math.round(value * 10000) / 10000;
      if (last === next) return;
      last = next;
      sampled = performance.timeOrigin + performance.now();
      if (performance.timeOrigin + performance.now() - written > 300) flush();
      else timer ??= setTimeout(flush, 300);
    },
    finish() { if (timer) flush(); },
  };
}
