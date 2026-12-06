import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

async function checkPackage(file, report, name, digestField, commit) {
  assert.equal(path.basename(file), name, "Unexpected release package name");
  const evidence = JSON.parse(await readFile(report, "utf8"));
  assert.equal(evidence.result, "PASS", `Package verification did not pass for ${name}`);
  assert.equal(evidence.commit, commit, `Verification used a different source commit for ${name}`);
  const sha256 = createHash("sha256").update(await readFile(file)).digest("hex");
  assert.equal(evidence[digestField], sha256, `Verified bytes differ for ${name}`);
  return { name, sha256 };
}

export async function verifyReleasePackages({ version, commit, installer, windowsReport, webZip, webReport }) {
  assert.match(version, /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/, "Expected a release version");
  assert.match(commit, /^[a-f0-9]{40}$/, "Expected a full release build commit");
  const [windows, web] = await Promise.all([
    checkPackage(installer, windowsReport, `Yomikura_${version}_x64-setup.exe`, "installerSha256", commit),
    checkPackage(webZip, webReport, `Yomikura-web-${version}.zip`, "webZipSha256", commit),
  ]);
  return { commit, windows, web };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [version, commit, installer, windowsReport, webZip, webReport] = process.argv.slice(2);
  console.log(JSON.stringify(await verifyReleasePackages({ version, commit, installer, windowsReport, webZip, webReport })));
}
