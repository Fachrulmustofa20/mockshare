import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './db.js';

export interface AppSettings {
  port: number;
  guideSeen?: boolean;
  defaultPassthroughUrl?: string;
}

const settingsPath = path.join(dataDir, 'settings.json');

export function readSettings(fallbackPort: number): AppSettings {
  try {
    if (fs.existsSync(settingsPath)) {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as Partial<AppSettings>;
      const port =
        typeof parsed.port === 'number' && parsed.port >= 1024 && parsed.port <= 65535
          ? Math.round(parsed.port)
          : fallbackPort;
      return {
        port,
        guideSeen: Boolean(parsed.guideSeen),
        defaultPassthroughUrl:
          typeof parsed.defaultPassthroughUrl === 'string'
            ? parsed.defaultPassthroughUrl.trim().replace(/\/+$/, '')
            : '',
      };
    }
  } catch {
    // Fallback to default port
  }
  return { port: fallbackPort, guideSeen: false, defaultPassthroughUrl: '' };
}

export function writeSettings(
  next: Partial<AppSettings>,
  fallbackPort = 4783
): AppSettings {
  const current = readSettings(fallbackPort);
  const port =
    typeof next.port === 'number'
      ? Math.max(1024, Math.min(65535, Math.round(next.port)))
      : current.port;
  const guideSeen =
    typeof next.guideSeen === 'boolean' ? next.guideSeen : Boolean(current.guideSeen);
  const defaultPassthroughUrl =
    typeof next.defaultPassthroughUrl === 'string'
      ? next.defaultPassthroughUrl.trim().replace(/\/+$/, '')
      : current.defaultPassthroughUrl ?? '';

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const merged: AppSettings = { port, guideSeen, defaultPassthroughUrl };
  fs.writeFileSync(settingsPath, JSON.stringify(merged, null, 2), 'utf-8');

  // Keep server/.env and client/vite.config.ts in sync when running in web workspace
  if (typeof next.port === 'number' && process.env.MOCKSHARE_EMBEDDED !== '1') {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, 'utf-8');
      const updated = /^PORT=.*$/m.test(envContent)
        ? envContent.replace(/^PORT=.*$/m, `PORT=${port}`)
        : `${envContent.trimEnd()}\nPORT=${port}\n`;
      fs.writeFileSync(envPath, updated, 'utf-8');
    }

    const viteConfigPath = path.resolve(process.cwd(), '../client/vite.config.ts');
    if (fs.existsSync(viteConfigPath)) {
      const viteContent = fs.readFileSync(viteConfigPath, 'utf-8');
      const updatedVite = viteContent.replace(
        /target:\s*'http:\/\/localhost:\d+'/g,
        `target: 'http://localhost:${port}'`
      );
      if (updatedVite !== viteContent) {
        fs.writeFileSync(viteConfigPath, updatedVite, 'utf-8');
      }
    }
  }

  return merged;
}
