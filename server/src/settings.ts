import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './db.js';

export type LogStorageMode = 'sqlite' | 'memory';

export interface AppSettings {
  port: number;
  guideSeen?: boolean;
  defaultPassthroughUrl?: string;
  logStorageMode?: LogStorageMode;
  logMaxCount?: number;
  logRetentionDays?: number;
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
      const logStorageMode: LogStorageMode =
        parsed.logStorageMode === 'memory' ? 'memory' : 'sqlite';
      const logMaxCount =
        typeof parsed.logMaxCount === 'number' && parsed.logMaxCount >= 20 && parsed.logMaxCount <= 2000
          ? Math.round(parsed.logMaxCount)
          : 500;
      const logRetentionDays =
        typeof parsed.logRetentionDays === 'number' &&
        parsed.logRetentionDays >= 0 &&
        parsed.logRetentionDays <= 365
          ? Math.round(parsed.logRetentionDays)
          : 0;
      return {
        port,
        guideSeen: Boolean(parsed.guideSeen),
        defaultPassthroughUrl:
          typeof parsed.defaultPassthroughUrl === 'string'
            ? parsed.defaultPassthroughUrl.trim().replace(/\/+$/, '')
            : '',
        logStorageMode,
        logMaxCount,
        logRetentionDays,
      };
    }
  } catch {
    // Fallback to default port
  }
  return {
    port: fallbackPort,
    guideSeen: false,
    defaultPassthroughUrl: '',
    logStorageMode: 'sqlite',
    logMaxCount: 500,
    logRetentionDays: 0,
  };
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
  const logStorageMode: LogStorageMode =
    next.logStorageMode === 'memory' || next.logStorageMode === 'sqlite'
      ? next.logStorageMode
      : current.logStorageMode ?? 'sqlite';
  const logMaxCount =
    typeof next.logMaxCount === 'number'
      ? Math.max(20, Math.min(2000, Math.round(next.logMaxCount)))
      : current.logMaxCount ?? 500;
  const logRetentionDays =
    typeof next.logRetentionDays === 'number'
      ? Math.max(0, Math.min(365, Math.round(next.logRetentionDays)))
      : current.logRetentionDays ?? 0;

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const merged: AppSettings = {
    port,
    guideSeen,
    defaultPassthroughUrl,
    logStorageMode,
    logMaxCount,
    logRetentionDays,
  };
  fs.writeFileSync(settingsPath, JSON.stringify(merged, null, 2), 'utf-8');

  // Keep server/.env and client/vite.config.ts in sync when running in web workspace
  if (typeof next.port === 'number') {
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
