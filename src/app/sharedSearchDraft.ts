import { create } from "zustand";

export const MAX_SHARED_TITLE_LENGTH = 500;

type SearchDraft = { title: string };

export const useSharedSearchDraft = create<SearchDraft | null>(() => null);

export function stageSharedSearchDraft(value: unknown) {
  const title = typeof value === "string" ? value.replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
  const validTitle = title.length <= MAX_SHARED_TITLE_LENGTH && !/^https?:\/\/\S+$/i.test(title);
  useSharedSearchDraft.setState({ title: validTitle ? title : "" }, true);
}
