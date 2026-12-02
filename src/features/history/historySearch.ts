import type { SuwayomiSdk } from "../../api/graphql/client";
import type { ChapterFilterInput } from "../../api/graphql/generated/graphql";

const maxTitleMatches = 2000;
const titlePageSize = 100;

export async function findHistoryBookIds(sdk: Pick<SuwayomiSdk, "FindHistoryBookIds">, title: string, signal?: AbortSignal) {
  const ids = new Set<number>();
  const cursors = new Set<unknown>();
  let after: unknown;
  for (let page = 0; page < maxTitleMatches / titlePageSize; page++) {
    const { mangas } = await sdk.FindHistoryBookIds({ title, first: titlePageSize, after }, undefined, signal);
    for (const { id } of mangas.nodes) ids.add(id);
    if (!mangas.pageInfo.hasNextPage) return { ids: [...ids], capped: false };
    after = mangas.pageInfo.endCursor;
    if (!mangas.nodes.length || typeof after !== "string" || !after || cursors.has(after)) throw new Error("Book title search did not advance.");
    cursors.add(after);
  }
  return { ids: [...ids], capped: true };
}

export function historyChapterFilter(query: string, ids: number[]): ChapterFilterInput {
  const lastReadAt = { greaterThan: "0" };
  if (!query) return { lastReadAt };
  const name = { includesInsensitive: query };
  return { lastReadAt, or: [{ name }, ...(ids.length ? [{ mangaId: { in: ids } }] : [])] };
}
