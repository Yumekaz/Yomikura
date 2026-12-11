import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { createGraphqlClient, sdkMetadataContext } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { BookDetailDialog } from "./BookDetailDialog";

const prefix = "yomikura.tags.v1:";
const compareTag = (tag: string) => tag.normalize("NFC").toLowerCase();
const createTagKey = () => prefix + Array.from(crypto.getRandomValues(new Uint8Array(16)),
  (byte) => byte.toString(16).padStart(2, "0")).join("");

export default function BookTags({ backend, mangaId, title }: { backend: ProgressBackend; mangaId: number; title: string }) {
  const client = useQueryClient();
  const sdk = useMemo(() => createGraphqlClient(backend.serverBaseUrl + "/api/graphql",
    { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const queryKey = ["book-tags", backend.key, backend.libraryId, mangaId];
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const readTags = async (signal: AbortSignal) => {
    const { manga } = await sdk.GetMangaNotes({ id: mangaId }, undefined, signal);
    await sdkMetadataContext(sdk)?.verify();
    if (manga.id !== mangaId) throw new Error("The library returned tags for a different book.");
    return manga.meta.filter(({ key, value }) => key.startsWith(prefix) && value.trim());
  };
  const tags = useQuery({ queryKey, queryFn: ({ signal }) => readTags(signal), retry: false });
  const visibleTags = new Map(tags.data?.map(({ value }) => [compareTag(value), value]));
  const label = input.trim().normalize("NFC");
  const duplicate = visibleTags.has(compareTag(label));

  const edit = useMutation({
    mutationFn: async ({ label, remove }: { label: string; remove: boolean }) => {
      const identity = compareTag(label);
      const signal = AbortSignal.timeout(15000);
      const stored = await readTags(signal);
      const matches = stored.filter(({ value }) => compareTag(value) === identity);
      if (remove ? !matches.length : matches.length) return stored;
      if (!isSelectedLibrary(backend)) throw new Error("The selected library changed. Reopen this book to edit its tags.");
      // Separate metadata rows let edits to different tags land independently.
      const metas = remove ? matches.map(({ key }) => ({ key, value: "" })) : [{ key: createTagKey(), value: label }];
      let failure: unknown;
      try {
        await sdk.SaveBookNoteRevision({ input: { items: [{ mangaIds: [mangaId], metas }] } }, undefined, signal);
      } catch (error) {
        failure = error;
      }
      const confirmed = await readTags(AbortSignal.timeout(10000));
      if (confirmed.some(({ value }) => compareTag(value) === identity) === remove) {
        throw failure ?? new Error("The library didn’t confirm the tag change. Try again.");
      }
      return confirmed;
    },
    onSuccess: async (confirmed, change) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, confirmed);
      if (!change.remove) setAdding(false);
      else requestAnimationFrame(() => { if (document.activeElement === document.body) addButton.current?.focus(); });
    },
  });

  return <div className="yomi-book-tags" role="group" aria-label="Personal tags">
    {[...visibleTags.values()].map((tag) => <span className="yomi-book-tag" key={compareTag(tag)}>
      <span>{tag}</span>
      <button type="button" aria-label={"Remove tag " + tag} data-tooltip="" disabled={edit.isPending}
        onClick={() => edit.mutate({ label: tag, remove: true })}><X aria-hidden="true" /></button>
    </span>)}
    {tags.isError ? <button type="button" className="yomi-text-link" onClick={() => void tags.refetch()}>Retry tags</button>
      : <button type="button" ref={addButton} className="yomi-book-add-tag" aria-haspopup="dialog" aria-disabled={edit.isPending || undefined}
        onClick={() => { if (!edit.isPending) { edit.reset(); setInput(""); setAdding(true); } }}><Plus aria-hidden="true" />Add tag</button>}
    {edit.isError && !adding && <p role="alert" className="yomi-book-tag-message">{getErrorMessage(edit.error)}</p>}
    {adding && <BookDetailDialog title="Add tag" subtitle={title} variant="compact" initialFocus={inputRef}
      busy={edit.isPending} onClose={() => setAdding(false)}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (label && !duplicate && !edit.isPending) edit.mutate({ label, remove: false });
      }}>
        <label className="block text-sm">Tag name
          <input ref={inputRef} className="yomi-field mt-2 w-full" value={input} maxLength={80}
            readOnly={edit.isPending} onChange={(event) => setInput(event.target.value)} />
        </label>
        {duplicate && <p role="status" className="mt-2 text-sm">This book already has that tag.</p>}
        {edit.isError && <p role="alert" className="mt-2 text-sm">{getErrorMessage(edit.error)}</p>}
        <div className="yomi-book-dialog-footer">
          <button type="button" className="yomi-button yomi-button-secondary" disabled={edit.isPending} onClick={() => setAdding(false)}>Cancel</button>
          <button type="submit" className="yomi-button yomi-button-primary" disabled={!label || duplicate || edit.isPending}>
            {edit.isPending ? "Adding…" : "Add tag"}
          </button>
        </div>
      </form>
    </BookDetailDialog>}
  </div>;
}
