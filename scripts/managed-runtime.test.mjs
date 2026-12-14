import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { stockRuntime } from "./fixtures/suwayomi-runtime-pins.mjs";
import { windowsRuntimePins } from "./release-sbom.mjs";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const native = read("src-tauri/src/lib.rs");
const verify = read(".github/workflows/verify.yml");
const publish = read(".github/workflows/publish.yml");
const smoke = read("scripts/smoke-test-installer.ps1");
const staged = read("scripts/build-patched-suwayomi-installer.ps1");
const fixture = read("scripts/fixtures/patched-suwayomi.mjs");

function checkPin(source, installer) {
  const { version, url, digest } = windowsRuntimePins(source).find(pin => pin.name === "Suwayomi-Server");
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const jar = "Suwayomi-Server-v" + version + ".jar";
  assert.equal(url, "https://github.com/Suwayomi/Suwayomi-Server/releases/download/v" + version + "/" + jar);
  assert.equal(source.match(/const SUWAYOMI_JAR_NAME: &str = "([^"]+)"/)?.[1], jar);
  assert.equal(installer.match(/\$backendVersion = "([^"]+)"/)?.[1], version);
  assert.equal(installer.match(/\$backendJarSha256 = "([^"]+)"/)?.[1], digest);
  return { version, jar, digest };
}

test("the managed runtime, installer, migration candidate, schema and release inventory agree", () => {
  const { version, jar, digest } = checkPin(native, smoke);
  assert.equal(stockRuntime.version, version);
  assert.equal(stockRuntime.sha256, digest);
  assert.equal(read("codegen.ts").match(/schema:\s*"([^"]+)"/)?.[1], "schemas/suwayomi/" + version + ".graphql");
  assert.ok(staged.includes("$stockName = '" + jar + "'"));
  assert.ok(staged.includes("$officialUrl = 'https://github.com/Suwayomi/Suwayomi-Server/releases/download/v" + version + "/' + $stockName"));
  assert.ok(verify.includes(".cache/local-metadata-runtime/" + jar));
  const stagedName = jar.replace(".jar", "-yomikura-staged.jar");
  assert.ok(staged.includes("$stagedName = '" + stagedName + "'"));
  assert.ok(read("scripts/fixtures/runtime-download.mjs").includes("stagedJarName = '" + stagedName + "'"));
  assert.ok(read("schemas/suwayomi/" + version + ".graphql").length > 0);
  for (const workflow of [verify, publish]) {
    const caches = [...workflow.matchAll(/yomikura-smoke-deps[\\/]([^"\s]+\.jar)/g)];
    assert.ok(caches.length);
    for (const [, name] of caches) assert.equal(name, jar);
  }
  assert.ok(verify.includes("$candidateVersion = '" + version + "'"));
  assert.ok(verify.includes("$candidateDigest -ne '" + digest + "'"));
  const hosted = read("scripts/fixtures/hosted-suwayomi.mjs");
  assert.ok(hosted.includes("version = '" + version + "', sha256: expected = '" + digest + "'"));
  assert.ok(staged.includes("$officialDigest = '" + digest + "'"));
  assert.ok(fixture.includes("managedJarName = '" + jar + "'"));
});

test("floating releases and inconsistent installer digests fail the pin check", () => {
  const { digest } = checkPin(native, smoke);
  assert.throws(() => checkPin(native.replace("/releases/download/", "/releases/latest/download/"), smoke));
  assert.throws(() => checkPin(native, smoke.replace(digest, "0".repeat(64))));
});

test("each candidate patch has a matching provenance check before the disposable installer build", () => {
  const commit = fixture.match(/const upstream = '([a-f0-9]{40})'/)?.[1];
  assert.ok(commit && verify.includes("ref: " + commit) && staged.includes("$manifest.upstream -cne '" + commit + "'"));
  const patches = readdirSync(new URL("../patches/suwayomi/", import.meta.url)).filter(name => name.endsWith(".patch"));
  assert.ok(patches.length);
  for (const name of patches) {
    const path = "patches/suwayomi/" + name;
    const field = fixture.split("\n").find(line => line.includes(path))?.match(/manifest\.(\w+)/)?.[1];
    assert.ok(field && verify.includes("sha256sum " + path) && verify.includes(field + ":"), name);
    assert.ok(staged.includes("'" + path + "').Hash -ne $manifest." + field), name);
  }
});
