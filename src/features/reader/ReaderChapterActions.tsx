import { useState, type MouseEvent } from "react";
import { Bookmark, ExternalLink } from "lucide-react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { isCurrentProgressBackend, saveProgressIntent } from "../../api/suwayomi/progressSync";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { safeExternalUrl } from "../../utils/externalNavigation";
import type { ReaderChapter } from "./readerChapter";

export default function ReaderChapterActions({ chapter, backend, bookmarked, isActive, onBookmark }: {
  chapter: ReaderChapter;
  backend: ProgressBackend;
  bookmarked: boolean;
  isActive: () => boolean;
  onBookmark: (chapterId: number, bookmarked: boolean) => void;
}) {
  const [saving, setSaving] = useState(false);
  const { notify } = useFeedback();
  const url = safeExternalUrl(chapter.sourceUrl);
  const current = () => isActive() && isCurrentProgressBackend(backend);

  const toggle = async () => {
    if (saving || !current()) return;
    setSaving(true);
    try {
      const result = await saveProgressIntent(backend, {
        kind: "explicit", libraryId: chapter.progressLibraryId, baseline: chapter.progressBaseline,
        chapter: { chapterId: chapter.id, chapterName: chapter.name, chapterNumber: chapter.chapterNumber, mangaId: chapter.mangaId,
          mangaTitle: chapter.mangaTitle, sourceOrder: chapter.sourceOrder, pageCount: chapter.pages.length, localPath: chapter.localPath },
        patch: { isBookmarked: !bookmarked },
      });
      if (!result.accepted) throw new Error("The chapter changed before its bookmark was saved. Reopen the chapter and try again.");
      onBookmark(chapter.id, !bookmarked);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Couldn’t save the chapter bookmark.", "error");
    } finally { setSaving(false); }
  };

  const checkLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!current()) event.preventDefault();
  };

  return <>
    <button type="button" className="yomi-icon-button" aria-label="Bookmark chapter" aria-pressed={bookmarked}
      title={bookmarked ? "Remove chapter bookmark" : "Bookmark chapter"} disabled={saving} onClick={() => void toggle()}>
      <Bookmark aria-hidden="true" className={bookmarked ? "fill-current text-yomi-jade" : undefined} />
    </button>
    {url && <a href={url} target="_blank" rel="noopener noreferrer" className="yomi-icon-button" aria-label="Open source chapter"
      title="Open source chapter" onClick={checkLink} onAuxClick={checkLink}><ExternalLink aria-hidden="true" /></a>}
  </>;
}
