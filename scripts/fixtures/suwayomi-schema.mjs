import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { buildClientSchema, concatAST, getIntrospectionQuery, Kind, lexicographicSortSchema, parse, printSchema, separateOperations, Source, validate } from "graphql";

export async function readSuwayomiSchema(server) {
  const response = await fetch(`${server.replace(/\/+$/, "")}/api/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: getIntrospectionQuery({ descriptions: false }) }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Suwayomi schema request returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (!payload.data?.__schema || payload.errors?.length) {
    throw new Error(`Suwayomi schema request failed. ${payload.errors?.map(({ message }) => message).join(" ") || "No schema returned."}`);
  }
  return lexicographicSortSchema(buildClientSchema(payload.data));
}

export async function readOperations(directory) {
  const files = (await readdir(directory, { recursive: true })).filter((file) => file.endsWith(".graphql")).sort();
  if (!files.length) throw new Error("No GraphQL operations were found.");
  const sources = await Promise.all(files.map(async (file) => parse(new Source(await readFile(path.join(directory, file), "utf8"), file))));
  return concatAST(sources);
}

export function checkOperations(schema, document) {
  const names = new Set();
  for (const definition of document.definitions) {
    if (definition.kind !== Kind.OPERATION_DEFINITION) continue;
    const name = definition.name?.value;
    if (!name || names.has(name)) throw new Error(`GraphQL operation names must be unique and explicit: ${name ?? "(unnamed)"}`);
    names.add(name);
  }
  return Object.fromEntries(Object.entries(separateOperations(document)).map(([name, operation]) => [
    name, validate(schema, operation).map(({ message }) => message),
  ]));
}

export const schemaText = (schema) => printSchema(schema) + "\n";
