import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { packageWebReader } from "../website/scripts/package-web-reader.mjs";

assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.env.RUNNER_OS, "Linux");

const run = promisify(execFile);
const source = process.cwd();
const root = path.resolve(".cache/web-shell-update");
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const variants = [
  {
    name: "html",
    sourcePath: "index.html",
    outputPath: "index.html",
    before: "</head>",
    after: '<meta name="yomikura-shell-probe" content="html-updated" /></head>',
  },
  {
    name: "cover",
    sourcePath: "public/placeholder-cover.svg",
    outputPath: "placeholder-cover.svg",
    before: "A neutral synthetic book cover placeholder.",
    after: "A neutral synthetic book cover placeholder. cover-updated",
  },
];

async function snapshot(directory) {
  const files = await readdir(directory, { recursive: true, withFileTypes: true });
  const entries = await Promise.all(files.filter((entry) => entry.isFile()).map(async (entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(directory, file), sha256(await readFile(file))];
  }));
  return new Map(entries);
}

async function pack(name, webRoot) {
  const destination = path.join(root, `${name}.zip`);
  const extracted = path.join(root, "extracted", name);
  const digest = await packageWebReader({
    source, webRoot, destination, version, reader: { commit: process.env.GITHUB_SHA },
  });
  await run("python3", ["-m", "zipfile", "-e", destination, extracted]);
  return { ...digest, workerSha256: sha256(await readFile(path.join(extracted, "sw.js"))) };
}

await mkdir(root, { recursive: true });
const baselineRoot = path.join(root, "baseline");
await cp("dist", baselineRoot, { recursive: true, force: false, errorOnExist: true });
const baseline = await snapshot(baselineRoot);
const evidence = { commit: process.env.GITHUB_SHA, baseline: await pack("baseline", baselineRoot) };

for (const variant of variants) {
  const original = await readFile(variant.sourcePath);
  const content = original.toString("utf8");
  assert.equal(content.split(variant.before).length, 2, `Expected one fixture target in ${variant.sourcePath}`);
  const webRoot = path.join(root, "build", variant.name);
  try {
    await writeFile(variant.sourcePath, content.replace(variant.before, variant.after));
    await run(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--configLoader", "native", "--outDir", webRoot], {
      timeout: 120000, maxBuffer: 1024 * 1024,
    });
  } finally {
    await writeFile(variant.sourcePath, original);
  }
  const changed = await snapshot(webRoot);
  assert.deepEqual([...changed.keys()].sort(), [...baseline.keys()].sort(), "The asset-only test must retain every output path");
  const differences = [...changed.keys()].filter((name) => name !== "sw.js" && changed.get(name) !== baseline.get(name));
  assert.deepEqual(differences, [variant.outputPath], "The test must change exactly one shell asset outside its worker");
  evidence[variant.name] = { changedAsset: variant.outputPath, ...await pack(variant.name, webRoot) };
}

await writeFile(path.join(root, "builds.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify(evidence));
