import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Puts Fubon's kit in `.fubon`. It is 19 MB and on no registry, so it is not a dependency. */

const VERSION = '2.5.0';
const SOURCE = `https://www.fbs.com.tw/TradeAPI_SDK/fubon_binary/fubon-neo-${VERSION}.nodejs.zip`;
const SHA_256 = 'e5f1b74d73f8d701c6b11a1a2317bcc5ae498e5d44b47ff6172d209b88bf8ec2';

const folder = fileURLToPath(new URL('../.fubon/', import.meta.url));
const archive = `fubon-neo-${VERSION}.tgz`;
const LARGEST_KIT = 100 * 1024 * 1024;

/** Takes the kit out of a download. Nothing in `target` is touched unless it is the right one. */
export const unpackKit = (zip: string, target: string, sha256 = SHA_256): void => {
  const kit = execFileSync('unzip', ['-p', zip, archive], { maxBuffer: LARGEST_KIT });
  if (createHash('sha256').update(kit).digest('hex') !== sha256) {
    throw new Error('The kit is not the one this was written for');
  }
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, archive), kit);
};

if (import.meta.main) {
  const response = await fetch(SOURCE);
  if (!response.ok) {
    throw new Error(`Fubon answered ${response.status} for ${SOURCE}`);
  }
  const download = mkdtempSync(join(tmpdir(), 'fubon-'));
  try {
    const zip = join(download, 'kit.zip');
    writeFileSync(zip, new Uint8Array(await response.arrayBuffer()));
    unpackKit(zip, folder);
  } finally {
    rmSync(download, { recursive: true });
  }
  const manifest = { dependencies: { 'fubon-neo': `file:${archive}` }, private: true };
  writeFileSync(`${folder}package.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  // A workspace of its own, or the install would be that of the app around it.
  writeFileSync(`${folder}pnpm-workspace.yaml`, 'packages:\n  - .\n');
  execFileSync('vp', ['install', '--ignore-scripts'], { cwd: folder, stdio: 'inherit' });
}
