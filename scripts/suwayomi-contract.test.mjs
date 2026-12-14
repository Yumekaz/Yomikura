import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildSchema, parse } from "graphql";
import { checkOperations, readOperations } from "./fixtures/suwayomi-schema.mjs";

const document = parse(`
  query Read($id: Int!) { chapter(id: $id) { ...PageFields } }
  fragment PageFields on Chapter { pageCount }
`);

test("rejects drift in an argument and nested field even if the root query is still present", () => {
  assert.deepEqual(checkOperations(buildSchema("type Query { chapter(id: Int!): Chapter } type Chapter { pageCount: Int! }"), document), { Read: [] });
  const errors = checkOperations(buildSchema("type Query { chapter(id: ID!): Chapter } type Chapter { id: ID!, page: Int }"), document).Read;
  assert.ok(errors.some((message) => message.includes('Cannot query field "pageCount"')));
  assert.ok(errors.some((message) => message.includes('expecting type "ID!"')));
});

test("checks the custom request documents together with the SDK operations", async () => {
  const schema = buildSchema(await readFile(new URL("../schemas/suwayomi/2.4.2373.graphql", import.meta.url), "utf8"));
  const results = checkOperations(schema, await readOperations("src/api/graphql"));
  for (const name of [
    "BackupSchedule", "SaveBackupSchedule", "CreateBackup", "ValidateBackup", "RestoreBackup", "GetRestoreStatus",
    "ConnectionTest", "LibraryLoginServer", "LibraryLogin", "RenewLibraryLogin",
    "YomikuraProtectedLibrary", "YomikuraLibraryIdentity", "YomikuraCreateLibraryIdentity",
    "ProgressUpdateCapability", "FetchChapters",
    "RecoverySourceBook", "RecoverySourceChapter", "RecoveryMatchBook", "RecoveryMatchChapter",
  ]) assert.deepEqual(results[name], [], name);
});

test("rejects duplicate operation names before one can hide the other", () => {
  const schema = buildSchema("type Query { chapter: Int }");
  assert.throws(() => checkOperations(schema, parse("query Read { missing } query Read { chapter }")), /unique.*Read/);
});
