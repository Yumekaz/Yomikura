import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { assertLibraryEntryBackend, libraryInventoryKey } from "../../components/library/libraryEntry";
import { BookDetailDialog } from "./BookDetailDialog";

interface MangaCategoryModalProps {
  backend: ProgressBackend;
  onClose: () => void;
  mangaId: number;
  title: string;
  currentCategoryIds: number[];
  allowRemoval: boolean;
}

export default function MangaCategoryModal({ backend, onClose, mangaId, title, currentCategoryIds, allowRemoval }: MangaCategoryModalProps) {
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState(currentCategoryIds);
  const sdk = useMemo(() => createGraphqlClient(backend.serverBaseUrl + "/api/graphql",
    { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);

  const categories = useQuery({
    queryKey: ["categories", backend.serverBaseUrl, backend.isDemo, backend.libraryId],
    queryFn: ({ signal }) => sdk.GetCategories(undefined, undefined, signal),
  });
  const save = useMutation({
    mutationFn: async (remove: boolean) => {
      assertLibraryEntryBackend(backend);
      const signal = AbortSignal.timeout(15000);
      if (remove) {
        await sdk.ToggleMangaLibrary({ input: { id: mangaId, patch: { inLibrary: false } } }, undefined, signal);
      } else {
        await sdk.UpdateMangaCategories({ input: { id: mangaId, patch: { clearCategories: true, addToCategories: selectedIds } } }, undefined, signal);
      }
      assertLibraryEntryBackend(backend);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["manga", String(mangaId), backend.serverBaseUrl, backend.isDemo] });
      void queryClient.invalidateQueries({ queryKey: ["library"] });
      void queryClient.invalidateQueries({queryKey:["updates"]});
      void queryClient.invalidateQueries({ queryKey: libraryInventoryKey(backend) });
      onClose();
    },
  });
  const changed = selectedIds.length !== currentCategoryIds.length || selectedIds.some((id) => !currentCategoryIds.includes(id));
  const entries = categories.data?.categories.nodes ?? [];

  return <BookDetailDialog title="Edit categories" subtitle={title} variant="compact" onClose={onClose} busy={save.isPending}>
    <form onSubmit={(event) => { event.preventDefault(); if (changed && categories.isSuccess && !save.isPending) save.mutate(false); }}>
      {categories.isPending && <p className="text-sm text-slate-400" role="status">Loading categories…</p>}
      {categories.isError && <p className="text-sm" role="alert">Categories couldn’t be loaded. <button type="button"
        className="yomi-text-link" onClick={() => void categories.refetch()}>Try again</button></p>}
      {categories.isSuccess && !entries.length && <p className="text-sm text-slate-400">Create a category in Library to organize this comic.</p>}
      <fieldset className="yomi-book-category-list" disabled={save.isPending}>
        <legend className="sr-only">Categories for this book</legend>
        {entries.map(({ id, name }) => {
          const categoryId = Number(id);
          return <label key={id}>
            <span>{name}</span>
            <input type="checkbox" checked={selectedIds.includes(categoryId)} onChange={(event) => {
              const checked = event.target.checked;
              setSelectedIds((current) => checked ? [...current, categoryId] : current.filter((item) => item !== categoryId));
            }} />
          </label>;
        })}
      </fieldset>
      {save.isError && <p role="alert" className="mt-3 text-sm">{getErrorMessage(save.error)}</p>}
      <div className="yomi-book-dialog-footer">
        {allowRemoval && <button type="button" className="yomi-button yomi-button-secondary yomi-book-remove" disabled={save.isPending}
          onClick={() => save.mutate(true)}>Remove from library</button>}
        <button type="button" className="yomi-button yomi-button-secondary" disabled={save.isPending} onClick={onClose}>Cancel</button>
        <button type="submit" className="yomi-button yomi-button-primary" disabled={!changed || !categories.isSuccess || save.isPending}>
          {save.isPending && !save.variables ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  </BookDetailDialog>;
}
