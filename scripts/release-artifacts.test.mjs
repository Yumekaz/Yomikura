import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { inspectUpdaterManifest } from "./verify-updater-manifest.mjs";
import { reconcileChecksums } from "./reconcile-artifact-checksums.mjs";
import { inspectReleaseOrigin, REQUIRED_RELEASE_BUILDS } from "./verify-release-origin.mjs";
import { verifyReleasePackages } from "./verify-release-packages.mjs";
import { resolveCargoRuntime, verifyReleaseSbom, windowsRuntimePins, writeReleaseSbom } from "./release-sbom.mjs";

const run = promisify(execFile);
const script = path.resolve("scripts/write-artifact-checksums.mjs");
async function fixture() {
  const parent = path.resolve(".cache");
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(path.join(parent, "release-assets-"));
  const bundle = path.join(root, "bundle"), output = path.join(root, "SHA256SUMS.txt");
  await mkdir(bundle);
  return { root, bundle, output };
}
async function asset(bundle, name, bytes = "hello") {
  const file = path.join(bundle, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
}

test("checksums verify assets downloaded without the build directory structure", async () => {
  const { bundle, output } = await fixture();
  await asset(bundle, "nsis/Yomikura_setup.exe");
  await asset(bundle, "nsis/Yomikura_setup.exe.sig");
  await asset(bundle, "nsis/Yomikura_setup.exe.spdx.json");
  await asset(bundle, "deb/staging/control.tar.gz");
  await asset(bundle, "deb/staging/data.tar.gz");
  await asset(bundle, "ignored.txt");
  await run(process.execPath, [script, bundle, output]);
  const lines = (await readFile(output, "utf8")).trim().split("\n").sort();
  const hello = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
  assert.deepEqual(lines, [`${hello}  Yomikura_setup.exe`, `${hello}  Yomikura_setup.exe.sig`, `${hello}  Yomikura_setup.exe.spdx.json`]);
});

test("duplicate flattened names fail instead of publishing ambiguous checksums", async () => {
  const { bundle, output } = await fixture();
  await asset(bundle, "first/Yomikura.exe");
  await asset(bundle, "second/yomikura.EXE");
  await assert.rejects(run(process.execPath, [script, bundle, output]), /Duplicate release asset name/);
  await assert.rejects(access(output));
});

test("an empty bundle cannot produce a successful checksum manifest", async () => {
  const { bundle, output } = await fixture();
  await asset(bundle, "notes.txt");
  await assert.rejects(run(process.execPath, [script, bundle, output]), /No release artifacts found/);
  await assert.rejects(access(output));
});

const tag = "v1.0.25-beta.1", repository = "example/Yomikura";
const updater = () => ({ version: "1.0.25-beta.1", platforms: Object.fromEntries(["windows-x86_64", "linux-x86_64", "darwin-aarch64"].map((target) => [target, { url: `https://github.com/${repository}/releases/download/${tag}/${target}.zip`, signature: "fixture-signature" }])) });

test("updater targets point to assets in the expected repository and release", () => {
  assert.equal(inspectUpdaterManifest(updater(), tag, repository).length, 3);
});

test("updater metadata cannot mix versions, repositories or nested asset paths", () => {
  const stale = updater(); stale.version = "1.0.24";
  assert.throws(() => inspectUpdaterManifest(stale, tag, repository), /version must match/);
  for (const url of [`https://github.com/other/project/releases/download/${tag}/app.zip`, `https://github.com/${repository}/releases/download/${tag}/folder%2Fapp.zip`]) {
    const changed = updater(); changed.platforms["windows-x86_64"].url = url;
    assert.throws(() => inspectUpdaterManifest(changed, tag, repository));
  }
});

test("updater metadata needs platform mappings and nonempty signatures", () => {
  const missing = updater(); delete missing.platforms["windows-x86_64"];
  assert.throws(() => inspectUpdaterManifest(missing, tag, repository), /Missing Windows/);
  const unsigned = updater(); unsigned.platforms["windows-x86_64"].signature = "";
  assert.throws(() => inspectUpdaterManifest(unsigned, tag, repository), /Missing updater signature/);
});

test("architecture-renamed updater archives retain the original build checksum", () => {
  const digest = "a".repeat(64);
  assert.equal(reconcileChecksums(`${digest}  Yomikura.app.tar.gz\n`, [{ name: "Yomikura_aarch64.app.tar.gz", digest }]), `${digest}  Yomikura_aarch64.app.tar.gz\n`);
});

test("a same-named altered upload cannot be replaced by a different matching asset", () => {
  const digest = "a".repeat(64);
  assert.throws(() => reconcileChecksums(`${digest}  Yomikura.exe\n`, [{ name: "Yomikura.exe", digest: "b".repeat(64) }, { name: "Other.exe", digest }]), /Uploaded bytes differ/);
});

test("missing or ambiguous renamed assets cannot produce a passing release manifest", () => {
  const digest = "a".repeat(64), text = `${digest}  Yomikura.app.tar.gz\n`;
  assert.throws(() => reconcileChecksums(text, []), /Missing or ambiguous/);
  assert.throws(() => reconcileChecksums(text, [{ name: "first.app.tar.gz", digest }, { name: "second.app.tar.gz", digest }]), /Missing or ambiguous/);
});

function releaseOrigin() {
  const commit = "a".repeat(40);
  return { run: { event: "push", path: ".github/workflows/publish.yml", head_repository: { full_name: repository }, head_sha: commit }, release: { draft: true, tag_name: tag, target_commitish: commit }, jobs: REQUIRED_RELEASE_BUILDS.map((name) => ({ name, conclusion: "success" })) };
}
test("draft verification can resume after a finalizer failure without rebuilding the app", () => {
  const { run, release, jobs } = releaseOrigin();
  assert.equal(inspectReleaseOrigin(run, release, [...jobs, { name: "Verify and publish release checksums", conclusion: "failure" }], tag, repository), run.head_sha);
});
test("published releases and different source commits cannot be finalized", () => {
  const { run, release, jobs } = releaseOrigin();
  assert.throws(() => inspectReleaseOrigin(run, { ...release, draft: false }, jobs, tag, repository), /unpublished draft/);
  assert.throws(() => inspectReleaseOrigin(run, { ...release, target_commitish: "b".repeat(40) }, jobs, tag, repository), /same commit/);
});
test("a failed or missing platform build cannot be substituted during finalization", () => {
  const { run, release, jobs } = releaseOrigin();
  assert.throws(() => inspectReleaseOrigin(run, release, jobs.slice(0, -1), tag, repository), /build gate did not pass/);
  assert.throws(() => inspectReleaseOrigin(run, release, jobs.map((job) => ({ ...job, conclusion: "failure" })), tag, repository), /build gate did not pass/);
});

test("promotion requires a passing report for each exact package and source commit", async () => {
  const { bundle } = await fixture();
  const version = "1.2.3";
  const commit = "a".repeat(40);
  const sha256 = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
  const options = { version, commit, installer: path.join(bundle, "Yomikura_1.2.3_x64-setup.exe"), webZip: path.join(bundle, "Yomikura-web-1.2.3.zip"),
    windowsReport: path.join(bundle, "windows.json"), webReport: path.join(bundle, "web.json") };
  await writeFile(options.installer, "hello");
  await writeFile(options.webZip, "hello");
  const windows = { result: "PASS", commit, installerSha256: sha256 };
  const web = { result: "PASS", commit, webZipSha256: sha256 };
  await writeFile(options.windowsReport, JSON.stringify(windows));
  await assert.rejects(verifyReleasePackages(options), /ENOENT/);
  await writeFile(options.webReport, JSON.stringify(web));
  const verified = await verifyReleasePackages(options);
  assert.equal(verified.windows.sha256, sha256);
  assert.equal(verified.web.sha256, sha256);
  await writeFile(options.windowsReport, JSON.stringify({ ...windows, result: "FAIL" }));
  await assert.rejects(verifyReleasePackages(options), /did not pass/);
  await writeFile(options.windowsReport, JSON.stringify(windows));
  await writeFile(options.webReport, JSON.stringify({ ...web, commit: "b".repeat(40) }));
  await assert.rejects(verifyReleasePackages(options), /different source commit/);
  await writeFile(options.webReport, JSON.stringify(web));
  await writeFile(options.webZip, "different build");
  await assert.rejects(verifyReleasePackages(options), /Verified bytes differ/);
});
test("an unrelated repository or workflow cannot provide the release checksums", () => {
  const { run, release, jobs } = releaseOrigin();
  assert.throws(() => inspectReleaseOrigin({ ...run, head_repository: { full_name: "other/project" } }, release, jobs, tag, repository), /this repository/);
  assert.throws(() => inspectReleaseOrigin({ ...run, path: ".github/workflows/verify.yml" }, release, jobs, tag, repository), /release build workflow/);
});

test("legacy Debian staging entries do not become downloadable installer checksums", () => {
  const digest = "a".repeat(64);
  const manifest = `${digest}  Yomikura.deb\n${"b".repeat(64)}  control.tar.gz\n${"c".repeat(64)}  data.tar.gz\n`;
  assert.equal(reconcileChecksums(manifest, [{ name: "Yomikura.deb", digest }]), `${digest}  Yomikura.deb\n`);
});

test("staging-only manifests and accidental staging uploads cannot pass", () => {
  const digest = "a".repeat(64), manifest = `${digest}  control.tar.gz\n`;
  assert.throws(() => reconcileChecksums(manifest, []), /No distributable build checksums/);
  assert.throws(() => reconcileChecksums(manifest, [{ name: "control.tar.gz", digest }]), /staging archive was uploaded/);
});

test("release SBOM identifies the exact web ZIP and its resolved production dependencies", async () => {
  const { root: source, bundle } = await fixture();
  const version = "1.2.3";
  const name = `Yomikura-web-${version}.zip`, artifact = path.join(bundle, name), commit = "a".repeat(40);
  await asset(source, "package.json", JSON.stringify({ version, dependencies: { "reader-runtime": "1.0.0" },
    devDependencies: { "reader-test": "1.0.0" } }));
  await asset(source, "node_modules/reader-runtime/package.json", JSON.stringify({ name: "reader-runtime", version: "1.0.0", dependencies: { "@fixture/image": "2.0.0" } }));
  await asset(source, "node_modules/@fixture/image/package.json", JSON.stringify({ name: "@fixture/image", version: "2.0.0" }));
  await asset(source, "node_modules/reader-test/package.json", JSON.stringify({ name: "reader-test", version: "1.0.0" }));
  await asset(bundle, name, "web package bytes");
  const inventory = await writeReleaseSbom({ source, artifact, kind: "web", commit });
  assert.equal(inventory.documentDescribes[0], "SPDXRef-Distribution");
  assert.deepEqual(inventory.packages.slice(1).map(({ externalRefs }) => externalRefs[0].referenceLocator),
    ["pkg:npm/%40fixture/image@2.0.0", "pkg:npm/reader-runtime@1.0.0"]);
  await verifyReleaseSbom(artifact, commit);
  await assert.rejects(verifyReleaseSbom(artifact, "b".repeat(40)));
  await asset(bundle, name, "altered bytes");
  await assert.rejects(verifyReleaseSbom(artifact, commit));
});

test("a signed inventory requires exactly one matching detached signature", async () => {
  const { bundle } = await fixture();
  const artifact = path.join(bundle, "Yomikura_1.2.3_x64-setup.exe");
  const commit = "a".repeat(40);
  const repo = "https://github.com/Yumekaz/Yomikura";
  const digest = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
  const checksums = [{ algorithm: "SHA256", checksumValue: digest }];
  const signature = { SPDXID: "SPDXRef-UpdaterSignature", packageFileName: path.basename(artifact) + ".sig", checksums };
  const inventory = { spdxVersion: "SPDX-2.3", documentNamespace: repo + "/sbom/" + commit + "/" + digest,
    packages: [{ SPDXID: "SPDXRef-Distribution", sourceInfo: repo + "/commit/" + commit, packageFileName: path.basename(artifact), checksums }, signature] };
  const save = () => writeFile(artifact + ".spdx.json", JSON.stringify(inventory));
  await writeFile(artifact, "hello");
  await save();
  await assert.rejects(verifyReleaseSbom(artifact, commit), /present together/);
  await writeFile(artifact + ".sig", "hello");
  await verifyReleaseSbom(artifact, commit);
  await writeFile(artifact + ".sig", "changed");
  await assert.rejects(verifyReleaseSbom(artifact, commit), /signature bytes differ/);
  inventory.packages.push(signature);
  await save();
  await assert.rejects(verifyReleaseSbom(artifact, commit), /present together/);
});

test("release inventory reads the production setup pins and Windows dependency graph", async () => {
  const pins = windowsRuntimePins(await readFile("src-tauri/src/lib.rs", "utf8"));
  assert.equal(pins.length, 2);
  for (const pin of pins) {
    assert.match(pin.digest, /^[a-f0-9]{64}$/);
    assert.ok(decodeURIComponent(pin.url).includes(pin.version));
  }
  const source = "registry+https://github.com/rust-lang/crates.io-index";
  const cargoPackage = (name, version) => ({ id: name, name, version, source });
  const dep = (pkg, kind = null) => ({ pkg, dep_kinds: [{ kind }] });
  assert.deepEqual(resolveCargoRuntime({
    version: 1,
    packages: [cargoPackage("app", "1.0.26"), cargoPackage("sha2", "0.10.9"), cargoPackage("serde", "1.0.0"),
      cargoPackage("builder", "2.0.0"), cargoPackage("test-only", "3.0.0")],
    resolve: { root: "app", nodes: [
      { id: "app", deps: [dep("sha2"), dep("builder", "build"), dep("test-only", "dev")] },
      { id: "sha2", deps: [dep("serde")] },
      { id: "serde", deps: [] },
    ] },
  }), [
    { name: "sha2", version: "0.10.9" }, { name: "serde", version: "1.0.0" },
  ]);
});
