import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function findCachedElectronZip() {
  const cacheRoot = path.join(os.homedir(), 'Library', 'Caches', 'electron');
  if (!fs.existsSync(cacheRoot)) return null;
  for (const entry of fs.readdirSync(cacheRoot)) {
    const dir = path.join(cacheRoot, entry);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const file of fs.readdirSync(dir)) {
      if (file.startsWith('electron-') && file.endsWith('-darwin-arm64.zip')) {
        return path.join(dir, file);
      }
    }
  }
  return null;
}

const cachedZip = !process.env.CI ? findCachedElectronZip() : null;
const distDir = '/tmp/mockshare-electron-dist';

if (cachedZip) {
  console.log(`Using cached Electron archive: ${cachedZip}`);
  fs.rmSync(distDir, { recursive: true, force: true });
  execSync(`ditto -x -k "${cachedZip}" "${distDir}"`, { stdio: 'inherit' });
  execSync(`npx electron-builder --mac --publish never -c.electronDist="${distDir}"`, {
    stdio: 'inherit',
  });
  fs.rmSync(distDir, { recursive: true, force: true });
} else {
  execSync('npx electron-builder --mac --publish never', { stdio: 'inherit' });
}
