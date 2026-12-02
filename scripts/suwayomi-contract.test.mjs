import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSchema, parse } from "graphql";
import { checkOperations } from "./fixtures/suwayomi-schema.mjs";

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
