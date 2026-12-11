import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const platform = process.env.TAURI_ENV_PLATFORM;
if (platform && platform !== 'windows') process.exit(0);
if (process.platform !== 'win32') {
  if (platform === 'windows') throw new Error('Build the Windows lifecycle helper on a Windows runner.');
  process.exit(0);
}

const root = fileURLToPath(new URL('../src-tauri/', import.meta.url));
const output = path.join(root, 'installer', '.generated');
mkdirSync(output, { recursive: true });
for (const [binary, flags] of [
  ["yomikura-lifecycle.exe", []],
  ["yomikura-uninstall-launcher.exe", ["--cfg", "yomi_gui_launcher"]],
]) {
  const result = spawnSync(process.env.RUSTC || 'rustc', [
    '--edition=2021', '--crate-name', 'yomikura_lifecycle',
    '-C', 'target-feature=+crt-static', '-C', 'opt-level=2', '-C', 'strip=debuginfo',
    path.join(root, 'src', 'lifecycle', 'main.rs'),
    ...flags,
    '-o', path.join(output, binary),
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
