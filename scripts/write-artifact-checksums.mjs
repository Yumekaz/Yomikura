import { createHash } from "node:crypto";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const [root = "src-tauri/target/release/bundle", output = "SHA256SUMS.txt"] = process.argv.slice(2);

async function collect(directory, depth = 0) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  const artifactPattern = /\.(appimage|deb|dmg|exe|msi|rpm|tar\.gz|zip|sig|spdx\.json)$/i;
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    // Final bundles live directly under their packager directory. Deeper
    // directories contain Debian staging archives and macOS app contents.
    if (entry.isDirectory() && depth === 0) files.push(...await collect(fullPath, depth + 1));
    else if (entry.isFile() && artifactPattern.test(entry.name)) files.push(fullPath);
  }
  return files;
}

const files = await collect(path.resolve(root));
if (!files.length) throw new Error(`No release artifacts found under ${root}`);

const lines = [];
const names = new Set();
for (const file of files.sort()) {
  // GitHub release assets are flat; build directories do not ship with them.
  const name = path.basename(file);
  if (names.has(name.toLowerCase())) throw new Error(`Duplicate release asset name: ${name}`);
  names.add(name.toLowerCase());
  const hash = createHash("sha256").update(await readFile(file)).digest("hex");
  lines.push(`${hash}  ${name}`);
}

await writeFile(output, `${lines.join("\n")}\n`, "utf8");
console.log(`Wrote ${lines.length} SHA-256 entries to ${output}`);
