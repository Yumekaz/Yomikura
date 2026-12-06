import { readFile, readdir } from "node:fs/promises";
import { buildSchema } from "graphql";
import { checkOperations, readOperations, readSuwayomiSchema } from "./fixtures/suwayomi-schema.mjs";

const documents = await readOperations("src/api/graphql");
const baseUrl = process.argv.find((argument) => argument.startsWith("--base-url="))?.slice("--base-url=".length);
const baseline = process.argv.includes("--baseline");
const directory = new URL("../schemas/suwayomi/", import.meta.url);
const targets = process.argv.includes("--pinned")
  ? await Promise.all((await readdir(directory)).filter((name) => name.endsWith(".graphql")).sort().map(async (name) => [
    name, buildSchema(await readFile(new URL(name, directory), "utf8")),
  ]))
  : [[baseUrl || "http://127.0.0.1:4567", await readSuwayomiSchema(baseUrl || "http://127.0.0.1:4567")]];

if (!targets.length) throw new Error("No pinned Suwayomi schemas were found.");
for (const [label, schema] of targets) {
  const operations = Object.entries(checkOperations(schema, documents));
  // The About panel falls back to RuntimeVersion when this field is absent.
  const unavailable = label === "2.3.2243.graphql" || baseline;
  const failures = operations.filter(([name, messages]) => messages.length > 0 &&
    !(unavailable && name === "RuntimeInfo" && messages.length === 1 && /Cannot query field "platformInfo" on type "AboutServerPayload"/.test(messages[0])));
  if (failures.length) {
    throw new Error(`Incompatible GraphQL operations on ${label}\n${failures.map(([name, messages]) => `${name}: ${messages.join(" ")}`).join("\n")}`);
  }
  const supported = operations.filter(([, messages]) => messages.length === 0).length;
  console.log(`Suwayomi API contract passed on ${label}: ${supported} operations and ${operations.length - supported} supported fallbacks.`);
}
