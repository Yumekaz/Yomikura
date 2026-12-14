import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { collectRuntimePackages } from "./generate-license-notices.mjs";

const run = promisify(execFile);
const repo = "https://github.com/Yumekaz/Yomikura";
const algorithm = "SHA256";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const checksums = (digest) => [{ algorithm, checksumValue: digest }];
const artifactId = "SPDXRef-Distribution";
const signatureId = "SPDXRef-UpdaterSignature";
const firstPartySource = (commit) => `${repo}/commit/${commit}`;
const sidecar = (artifact) => artifact + ".spdx.json";

export function windowsRuntimePins(source) {
  // Read the same values the installer enforces before extracting or running either download.
  const java = source.match(/\("windows",\s*"x86_64"\)\s*=>\s*\(\s*"(?<url>https:\/\/[^"]+)",\s*"(?<hash>[a-f0-9]{64})"/)?.groups;
  const backend = source.match(/const SUWAYOMI_JAR_URL: &str\s*=\s*"(?<url>https:\/\/[^"]+)";/)?.groups;
  const backendHash = source.match(/const SUWAYOMI_JAR_SHA256: &str\s*=\s*"([a-f0-9]{64})";/)?.[1];
  const javaVersion = java && decodeURIComponent(new URL(java.url).pathname).match(/\/jdk-([^/]+)\//)?.[1];
  const backendVersion = backend && new URL(backend.url).pathname.match(/\/releases\/download\/v([^/]+)\//)?.[1];
  assert.ok(javaVersion && backendVersion && backendHash, "Expected production Java and Suwayomi download pins");
  return [
    { name: "Eclipse Temurin JRE", version: javaVersion, url: java.url, digest: java.hash },
    { name: "Suwayomi-Server", version: backendVersion, url: backend.url, digest: backendHash },
  ];
}

export function resolveCargoRuntime({ version, packages, resolve }) {
  assert.equal(version, 1, "Expected Cargo metadata version 1");
  assert.ok(resolve?.root, "Expected a resolved Windows application");
  const packagesById = new Map(packages.map((pkg) => [pkg.id, pkg]));
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const components = [];
  const reachable = new Set([resolve.root]);
  for (const id of reachable) {
    const node = nodes.get(id), pkg = packagesById.get(id);
    assert.ok(node && pkg, "Cargo metadata is missing a resolved dependency");
    for (const dependency of node.deps) {
      if (dependency.dep_kinds.some(({ kind }) => kind === null)) reachable.add(dependency.pkg);
    }
    if (id !== resolve.root) {
      assert.ok(/^(registry|sparse)\+/.test(pkg.source ?? ""), `Record the source of Cargo package ${pkg.name}`);
      components.push({ name: pkg.name, version: pkg.version });
    }
  }
  assert.ok(components.length, "Expected resolved Windows Rust dependencies");
  return components;
}

function packageReference(id, name, versionInfo, extras = {}) {
  return { SPDXID: id, name, versionInfo, downloadLocation: "NOASSERTION", filesAnalyzed: false,
    licenseConcluded: "NOASSERTION", licenseDeclared: "NOASSERTION", copyrightText: "NOASSERTION", ...extras };
}

function resolvedComponents(collection, ecosystem) {
  const unique = new Map(collection.map(({ name, version }) => [`${name}@${version}`, { name, version }]));
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
    .map(({ name, version }, index) => packageReference(`SPDXRef-${ecosystem}-${index + 1}`, name, version, {
      externalRefs: [{ referenceCategory: "PACKAGE-MANAGER", referenceType: "purl",
        referenceLocator: `pkg:${ecosystem}/${name.split("/").map(encodeURIComponent).join("/")}@${encodeURIComponent(version)}` }],
    }));
}

export async function writeReleaseSbom({ source, artifact, kind, commit }) {
  assert.ok(/^[a-f0-9]{40}$/.test(commit), "A software inventory requires the full build commit");
  assert.ok(kind === "windows" || kind === "web", "Choose a Windows installer or web ZIP");
  const { version } = JSON.parse(await readFile(path.join(source, "package.json"), "utf8"));
  const name = path.basename(artifact);
  assert.ok(name === (kind === "windows" ? `Yomikura_${version}_x64-setup.exe` : `Yomikura-web-${version}.zip`));
  const digest = sha256(await readFile(artifact));
  const distribution = packageReference(artifactId, kind === "windows" ? "Yomikura Windows installer" : "Yomikura web ZIP",
    version, { packageFileName: name, checksums: checksums(digest), sourceInfo: firstPartySource(commit) });
  const production = await collectRuntimePackages(source);
  const frontend = resolvedComponents(production.map(({ pkg }) => ({ name: pkg.name, version: pkg.version })), "npm");
  const packages = [distribution, ...frontend];
  const relationship = (relatedSpdxElement, relationshipType, comment) => ({
    spdxElementId: artifactId, relatedSpdxElement, relationshipType, ...(comment ? { comment } : {}),
  });
  const relationships = frontend.map(({ SPDXID }) => relationship(SPDXID, "DEPENDS_ON", "Resolved production input to the frontend build."));

  if (kind === "windows") {
    const { stdout } = await run("cargo", ["metadata", "--color", "never", "--locked", "--format-version", "1",
      "--filter-platform", "x86_64-pc-windows-msvc", "--features", "tauri/custom-protocol"],
      { cwd: path.join(source, "src-tauri"), windowsHide: true, timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
    const native = resolvedComponents(resolveCargoRuntime(JSON.parse(stdout)), "cargo");
    packages.push(...native);
    relationships.push(...native.map(({ SPDXID }) => relationship(SPDXID, "DEPENDS_ON", "Resolved Windows Rust dependency.")));
    const pins = windowsRuntimePins(await readFile(path.join(source, "src-tauri", "src", "lib.rs"), "utf8"));
    for (const [index, pin] of pins.entries()) {
      const id = `SPDXRef-SetupRuntime-${index + 1}`;
      packages.push(packageReference(id, pin.name, pin.version, { downloadLocation: pin.url, checksums: checksums(pin.digest) }));
      relationships.push({ spdxElementId: id, relatedSpdxElement: artifactId,
        relationshipType: "OPTIONAL_DEPENDENCY_OF", comment: "Downloaded during managed Windows setup if needed." });
    }
    const signature = await updaterSignature(artifact);
    if (signature) {
      packages.push(packageReference(signatureId, "Yomikura Tauri updater signature", version,
        { packageFileName: name + ".sig", checksums: checksums(sha256(signature)) }));
      relationships.push({ spdxElementId: signatureId, relatedSpdxElement: artifactId, relationshipType: "OTHER", comment: "Detached Tauri updater signature for this installer." });
    }
  }
  const document = {
    spdxVersion: "SPDX-2.3", dataLicense: "CC0-1.0", SPDXID: "SPDXRef-DOCUMENT",
    name, documentNamespace: `${repo}/sbom/${commit}/${digest}`,
    creationInfo: { created: new Date().toISOString().replace(/\.\d+Z$/, "Z"), creators: ["Tool: Yomikura release inventory"] },
    documentDescribes: [artifactId], packages, relationships,
  };
  await writeFile(sidecar(artifact), JSON.stringify(document, null, 2) + "\n");
  return document;
}

async function updaterSignature(artifact) {
  return readFile(artifact + ".sig").catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}

export async function verifyReleaseSbom(artifact, commit) {
  const inventory = JSON.parse(await readFile(sidecar(artifact), "utf8"));
  const digest = sha256(await readFile(artifact));
  assert.equal(inventory.spdxVersion, "SPDX-2.3");
  assert.equal(inventory.documentNamespace, `${repo}/sbom/${commit}/${digest}`);
  const distribution = inventory.packages.filter(({ SPDXID }) => SPDXID === artifactId);
  assert.equal(distribution.length, 1);
  assert.equal(distribution[0].sourceInfo, firstPartySource(commit));
  assert.equal(distribution[0].packageFileName, path.basename(artifact));
  assert.deepEqual(distribution[0].checksums, checksums(digest), "Software inventory does not match this package");
  const signature = await updaterSignature(artifact);
  const signatures = inventory.packages.filter(({ SPDXID }) => SPDXID === signatureId);
  assert.equal(signatures.length, signature ? 1 : 0, "Updater signature and inventory must be present together");
  if (signature) {
    assert.ok(signature.length > 0, "Updater signature is empty");
    const [entry] = signatures;
    assert.equal(entry?.packageFileName, path.basename(artifact) + ".sig");
    assert.deepEqual(entry.checksums, checksums(sha256(signature)), "Inventory updater signature bytes differ");
  }
  return inventory;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [kind, artifact, commit = process.env.GITHUB_SHA] = process.argv.slice(2);
  if (kind === "verify") await verifyReleaseSbom(artifact, commit);
  else await writeReleaseSbom({ source: process.cwd(), artifact, kind, commit });
}
