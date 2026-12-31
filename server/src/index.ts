import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  db,
  mapEndpoint,
  mapEnvironment,
  mapHttpRequest,
  mapLog,
  mapProject,
  mapRule,
  seedDemoProjectForUser,
} from './db.js';
import { localWorkspaceMiddleware } from './auth.js';
import { findBestMatchingEndpoint, normalizePath, selectMatchingRule } from './matcher.js';
import { createMcpHandlers } from './mcp.js';
import { readSettings, writeSettings } from './settings.js';
import type { RequestLog } from './types.js';

const memoryLogs = new Map<string, RequestLog[]>();
const MAX_LOG_BODY_CHARS = 65_536;

function truncateLogText(text: string): string {
  if (!text || text.length <= MAX_LOG_BODY_CHARS) return text;
  return `${text.slice(0, MAX_LOG_BODY_CHARS)}\n... [truncated ${text.length - MAX_LOG_BODY_CHARS} chars]`;
}

function pruneSqliteProjectLogs(
  projectId: string,
  source: 'mock' | 'http_client',
  maxCount: number,
  retentionDays: number
) {
  if (retentionDays > 0) {
    const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
    db.prepare(
      'DELETE FROM request_logs WHERE project_id = ? AND source = ? AND created_at < ?'
    ).run(projectId, source, cutoff);
  }
  db.prepare(
    `DELETE FROM request_logs WHERE project_id = ? AND source = ? AND id NOT IN (
      SELECT id FROM request_logs WHERE project_id = ? AND source = ? ORDER BY created_at DESC LIMIT ?
    )`
  ).run(projectId, source, projectId, source, maxCount);
}

function recordProjectLog(entry: RequestLog) {
  const settings = readSettings(activePort);
  const mode = settings.logStorageMode ?? 'sqlite';
  const maxCount = settings.logMaxCount ?? 500;
  const retentionDays = settings.logRetentionDays ?? 0;

  const cleanEntry: RequestLog = {
    ...entry,
    requestBody: truncateLogText(entry.requestBody),
    responseBody: truncateLogText(entry.responseBody),
  };

  if (mode === 'memory') {
    const key = `${cleanEntry.projectId}:${cleanEntry.source ?? 'mock'}`;
    const list = memoryLogs.get(key) ?? [];
    list.unshift(cleanEntry);
    if (list.length > maxCount) list.length = maxCount;
    memoryLogs.set(key, list);
    broadcastProjectLog(cleanEntry);
    return;
  }

  db.prepare(
    `INSERT INTO request_logs
      (id, project_id, source, endpoint_id, rule_id, rule_name, method, path, full_url, request_headers, request_query, request_body, response_status, response_headers, response_body, delay_ms, duration_ms, matched, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    cleanEntry.id,
    cleanEntry.projectId,
    cleanEntry.source ?? 'mock',
    cleanEntry.endpointId,
    cleanEntry.ruleId,
    cleanEntry.ruleName,
    cleanEntry.method,
    cleanEntry.path,
    cleanEntry.fullUrl,
    JSON.stringify(cleanEntry.requestHeaders),
    JSON.stringify(cleanEntry.requestQuery),
    cleanEntry.requestBody,
    cleanEntry.responseStatus,
    JSON.stringify(cleanEntry.responseHeaders),
    cleanEntry.responseBody,
    cleanEntry.delayMs,
    cleanEntry.durationMs,
    cleanEntry.matched ? 1 : 0,
    cleanEntry.createdAt
  );

  pruneSqliteProjectLogs(
    cleanEntry.projectId,
    cleanEntry.source ?? 'mock',
    maxCount,
    retentionDays
  );

  broadcastProjectLog(cleanEntry);
}
import { broadcastProjectLog, subscribeProjectLogs } from './sse.js';
import type { HttpMethod } from './types.js';

try {
  process.loadEnvFile();
} catch {
  // Ignore when .env is absent
}

type AppVariables = {
  userId: string;
};

const app = new Hono<{ Variables: AppVariables }>();

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    allowHeaders: ['*'],
    exposeHeaders: ['*'],
  })
);

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `project-${Math.random().toString(36).slice(2, 7)}`;
}

// ---------------------------------------------------------------------------
// Management API: Projects (Local Workspace)
// ---------------------------------------------------------------------------
app.use('/api/*', localWorkspaceMiddleware);

function getOwnedProject(projectId: string, userId: string) {
  return db
    .prepare('SELECT * FROM projects WHERE id = ? AND owner_id = ?')
    .get(projectId, userId) as Record<string, unknown> | undefined;
}

function getOwnedEndpoint(endpointId: string, userId: string) {
  return db
    .prepare(
      `SELECT e.* FROM endpoints e
       JOIN projects p ON p.id = e.project_id
       WHERE e.id = ? AND p.owner_id = ?`
    )
    .get(endpointId, userId) as Record<string, unknown> | undefined;
}

function getOwnedRule(ruleId: string, userId: string) {
  return db
    .prepare(
      `SELECT r.* FROM response_rules r
       JOIN endpoints e ON e.id = r.endpoint_id
       JOIN projects p ON p.id = e.project_id
       WHERE r.id = ? AND p.owner_id = ?`
    )
    .get(ruleId, userId) as Record<string, unknown> | undefined;
}

function detectLocalIp(): string {
  const nets = os.networkInterfaces();
  let fallback = '';
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        if (name === 'en0' || name === 'eth0' || name === 'wlan0') {
          return addr.address;
        }
        if (!fallback) fallback = addr.address;
      }
    }
  }
  return fallback;
}

app.get('/api/settings', (c) => {
  const settings = readSettings(activePort);
  return c.json({
    port: activePort,
    isDesktop: false,
    guideSeen: Boolean(settings.guideSeen),
    defaultPassthroughUrl: settings.defaultPassthroughUrl ?? '',
    logStorageMode: settings.logStorageMode ?? 'sqlite',
    logMaxCount: settings.logMaxCount ?? 500,
    logRetentionDays: settings.logRetentionDays ?? 0,
    localIp: detectLocalIp(),
  });
});

app.put('/api/settings', async (c) => {
  const body = await c.req.json().catch(() => null);
  const patch: {
    port?: number;
    guideSeen?: boolean;
    defaultPassthroughUrl?: string;
    logStorageMode?: 'sqlite' | 'memory';
    logMaxCount?: number;
    logRetentionDays?: number;
  } = {};

  if (body?.port !== undefined) {
    const nextPort = Number(body.port);
    if (!Number.isInteger(nextPort) || nextPort < 1024 || nextPort > 65535) {
      return c.json({ error: 'Port must be an integer between 1024 and 65535' }, 400);
    }
    patch.port = nextPort;
  }

  if (typeof body?.guideSeen === 'boolean') {
    patch.guideSeen = body.guideSeen;
  }

  if (typeof body?.defaultPassthroughUrl === 'string') {
    patch.defaultPassthroughUrl = body.defaultPassthroughUrl.trim().replace(/\/+$/, '');
  }

  if (body?.logStorageMode === 'memory' || body?.logStorageMode === 'sqlite') {
    patch.logStorageMode = body.logStorageMode;
  }

  if (body?.logMaxCount !== undefined) {
    const n = Number(body.logMaxCount);
    if (Number.isFinite(n)) patch.logMaxCount = n;
  }

  if (body?.logRetentionDays !== undefined) {
    const d = Number(body.logRetentionDays);
    if (Number.isFinite(d)) patch.logRetentionDays = d;
  }

  const saved = writeSettings(patch, activePort);

  if (saved.logStorageMode === 'sqlite' && (saved.logRetentionDays ?? 0) > 0) {
    const cutoff = new Date(
      Date.now() - (saved.logRetentionDays ?? 0) * 86_400_000
    ).toISOString();
    db.prepare('DELETE FROM request_logs WHERE created_at < ?').run(cutoff);
  }

  if (typeof patch.port === 'number' && saved.port !== activePort) {
    setTimeout(() => {
      if (activeServer && typeof activeServer.close === 'function') {
        activeServer.close(() => {
          startServer(saved.port);
        });
      } else {
        startServer(saved.port);
      }
    }, 80);
  }

  return c.json({
    port: saved.port,
    guideSeen: Boolean(saved.guideSeen),
    defaultPassthroughUrl: saved.defaultPassthroughUrl ?? '',
    logStorageMode: saved.logStorageMode ?? 'sqlite',
    logMaxCount: saved.logMaxCount ?? 500,
    logRetentionDays: saved.logRetentionDays ?? 0,
    isDesktop: false,
    redirectUrl: `http://localhost:${saved.port}`,
  });
});

app.get('/api/projects', (c) => {
  const userId = c.get('userId');
  seedDemoProjectForUser(userId);
  const rows = db
    .prepare('SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at ASC')
    .all(userId) as Record<string, unknown>[];
  return c.json(rows.map(mapProject));
});

app.post('/api/projects', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => null);
  if (!body || !body.name || typeof body.name !== 'string') {
    return c.json({ error: 'Project name is required' }, 400);
  }

  const id = randomUUID();
  const name = body.name.trim();
  const slug = slugify(typeof body.slug === 'string' && body.slug.trim() ? body.slug : name);
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const passthroughUrl =
    typeof body.passthroughUrl === 'string' ? body.passthroughUrl.trim().replace(/\/+$/, '') : '';
  const createdAt = new Date().toISOString();

  const existing = db.prepare('SELECT id FROM projects WHERE slug = ?').get(slug);
  if (existing) {
    return c.json({ error: `Slug "${slug}" is already in use` }, 409);
  }

  db.prepare(
    'INSERT INTO projects (id, owner_id, name, slug, description, passthrough_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, userId, name, slug, description, passthroughUrl, createdAt);

  const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  return c.json(mapProject(created), 201);
});

app.patch('/api/projects/:projectId', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  const existing = getOwnedProject(projectId, userId);
  if (!existing) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const body = await c.req.json().catch(() => ({}));
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : String(existing.name);
  const slug =
    typeof body.slug === 'string' && body.slug.trim()
      ? slugify(body.slug)
      : String(existing.slug);
  const description =
    typeof body.description === 'string' ? body.description.trim() : String(existing.description ?? '');
  const passthroughUrl =
    typeof body.passthroughUrl === 'string'
      ? body.passthroughUrl.trim().replace(/\/+$/, '')
      : String(existing.passthrough_url ?? '');

  const conflict = db
    .prepare('SELECT id FROM projects WHERE slug = ? AND id != ?')
    .get(slug, projectId);
  if (conflict) {
    return c.json({ error: `Slug "${slug}" is already in use` }, 409);
  }

  db.prepare(
    'UPDATE projects SET name = ?, slug = ?, description = ?, passthrough_url = ? WHERE id = ? AND owner_id = ?'
  ).run(name, slug, description, passthroughUrl, projectId, userId);

  const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<
    string,
    unknown
  >;
  return c.json(mapProject(updated));
});

app.delete('/api/projects/:projectId', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  const info = db
    .prepare('DELETE FROM projects WHERE id = ? AND owner_id = ?')
    .run(projectId, userId);
  if (info.changes === 0) {
    return c.json({ error: 'Project not found' }, 404);
  }
  return c.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Management API: Endpoints
// ---------------------------------------------------------------------------
const VALID_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY']);

app.get('/api/projects/:projectId/endpoints', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const rows = db
    .prepare('SELECT * FROM endpoints WHERE project_id = ? ORDER BY position ASC, created_at ASC')
    .all(projectId) as Record<string, unknown>[];

  const endpoints = rows.map((row) => {
    const ep = mapEndpoint(row);
    const rulesCount = (
      db
        .prepare('SELECT COUNT(*) as count FROM response_rules WHERE endpoint_id = ?')
        .get(ep.id) as { count: number }
    ).count;
    return { ...ep, rulesCount };
  });

  return c.json(endpoints);
});

app.post('/api/projects/:projectId/endpoints', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  const project = getOwnedProject(projectId, userId);
  if (!project) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body.path !== 'string') {
    return c.json({ error: 'Endpoint path is required' }, 400);
  }

  const method = String(body.method ?? 'GET').toUpperCase() as HttpMethod;
  if (!VALID_METHODS.has(method)) {
    return c.json({ error: 'Invalid HTTP method' }, 400);
  }

  const epId = randomUUID();
  const folder = typeof body.folder === 'string' ? body.folder.trim() : '';
  const normPath = normalizePath(body.path);
  const name = typeof body.name === 'string' ? body.name.trim() : `${method} ${normPath}`;
  const enabled = body.enabled === false ? 0 : 1;
  const passthrough = body.passthrough === true ? 1 : 0;
  const now = new Date().toISOString();

  const maxPosRow = db
    .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM endpoints WHERE project_id = ?')
    .get(projectId) as { maxPos: number };
  const position = maxPosRow.maxPos + 1;

  db.prepare(
    'INSERT INTO endpoints (id, project_id, folder, position, method, path, name, enabled, passthrough, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(epId, projectId, folder, position, method, normPath, name, enabled, passthrough, now);

  if (folder) {
    db.prepare(
      'INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
    ).run(randomUUID(), projectId, folder, now);
  }

  // Create a default response rule automatically so the endpoint works immediately
  db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    epId,
    'Default Response',
    1,
    1,
    'all',
    '[]',
    '[]',
    '[]',
    200,
    JSON.stringify({ 'Content-Type': 'application/json' }),
    JSON.stringify({ ok: true, message: 'Mock response' }, null, 2),
    0,
    0,
    now
  );

  const created = db.prepare('SELECT * FROM endpoints WHERE id = ?').get(epId) as Record<
    string,
    unknown
  >;
  return c.json({ ...mapEndpoint(created), rulesCount: 1 }, 201);
});

app.patch('/api/endpoints/:endpointId', async (c) => {
  const userId = c.get('userId');
  const endpointId = c.req.param('endpointId');
  const existing = getOwnedEndpoint(endpointId, userId);
  if (!existing) {
    return c.json({ error: 'Endpoint not found' }, 404);
  }

  const body = await c.req.json().catch(() => ({}));
  const folder = typeof body.folder === 'string' ? body.folder.trim() : String(existing.folder ?? '');
  const method =
    typeof body.method === 'string' && VALID_METHODS.has(body.method.toUpperCase() as HttpMethod)
      ? (body.method.toUpperCase() as HttpMethod)
      : (String(existing.method) as HttpMethod);
  const epPath =
    typeof body.path === 'string' ? normalizePath(body.path) : String(existing.path);
  const name = typeof body.name === 'string' ? body.name.trim() : String(existing.name);
  const enabled =
    typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : Number(existing.enabled);
  const passthrough =
    typeof body.passthrough === 'boolean'
      ? body.passthrough
        ? 1
        : 0
      : Number(existing.passthrough ?? 0);

  db.prepare(
    'UPDATE endpoints SET folder = ?, method = ?, path = ?, name = ?, enabled = ?, passthrough = ? WHERE id = ?'
  ).run(folder, method, epPath, name, enabled, passthrough, endpointId);

  if (folder) {
    db.prepare(
      'INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
    ).run(randomUUID(), String(existing.project_id), folder, new Date().toISOString());
  }

  const updated = db.prepare('SELECT * FROM endpoints WHERE id = ?').get(endpointId) as Record<
    string,
    unknown
  >;
  return c.json(mapEndpoint(updated));
});

app.delete('/api/endpoints/:endpointId', (c) => {
  const userId = c.get('userId');
  const endpointId = c.req.param('endpointId');
  if (!getOwnedEndpoint(endpointId, userId)) {
    return c.json({ error: 'Endpoint not found' }, 404);
  }
  const info = db.prepare('DELETE FROM endpoints WHERE id = ?').run(endpointId);
  if (info.changes === 0) {
    return c.json({ error: 'Endpoint not found' }, 404);
  }
  return c.json({ deleted: true });
});

app.put('/api/projects/:projectId/endpoints/reorder', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const items = Array.isArray(body?.items) ? body.items : null;
  if (!items) {
    return c.json({ error: 'items array is required' }, 400);
  }

  const stmt = db.prepare(
    'UPDATE endpoints SET folder = ?, position = ? WHERE id = ? AND project_id = ?'
  );
  for (const item of items) {
    if (item && typeof item.id === 'string' && typeof item.position === 'number') {
      const folder = typeof item.folder === 'string' ? item.folder.trim() : '';
      stmt.run(folder, Math.round(item.position), item.id, projectId);
    }
  }

  return c.json({ reordered: true });
});

app.post('/api/projects/:projectId/import', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const items = Array.isArray(body?.endpoints) ? body.endpoints : null;
  if (!items || items.length === 0) {
    return c.json({ error: 'endpoints array is required' }, 400);
  }

  const maxPosRow = db
    .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM endpoints WHERE project_id = ?')
    .get(projectId) as { maxPos: number };
  let position = maxPosRow.maxPos + 1;
  const now = new Date().toISOString();
  let importedCount = 0;

  const insertFolder = db.prepare(
    'INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
  );
  const insertEndpoint = db.prepare(
    'INSERT INTO endpoints (id, project_id, folder, position, method, path, name, enabled, passthrough, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?)'
  );
  const insertRule = db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, 'all', '[]', '[]', '[]', ?, ?, ?, 0, 0, ?)`
  );

  db.exec('BEGIN');
  try {
    for (const raw of items) {
      if (!raw || typeof raw.path !== 'string') continue;
      const rawMethod = String(raw.method ?? 'GET').toUpperCase() as HttpMethod;
      const method = VALID_METHODS.has(rawMethod) ? rawMethod : 'ANY';
      const normPath = normalizePath(raw.path);
      const folder = typeof raw.folder === 'string' ? raw.folder.trim() : '';
      const name =
        typeof raw.name === 'string' && raw.name.trim()
          ? raw.name.trim()
          : `${method} ${normPath}`;

      const epId = randomUUID();
      insertEndpoint.run(epId, projectId, folder, position++, method, normPath, name, now);
      if (folder) {
        insertFolder.run(randomUUID(), projectId, folder, now);
      }

      const rules = Array.isArray(raw.rules) ? raw.rules : [];
      if (rules.length > 0) {
        const hasDefault = rules.some((r: { isDefault?: boolean }) => r?.isDefault === true);
        rules.forEach((rule: {
          name?: string;
          statusCode?: number;
          responseHeaders?: Record<string, string>;
          responseBody?: string;
          isDefault?: boolean;
        }, idx: number) => {
          const ruleName =
            typeof rule?.name === 'string' && rule.name.trim()
              ? rule.name.trim()
              : `Example ${idx + 1}`;
          const statusCode =
            typeof rule?.statusCode === 'number' && rule.statusCode >= 100 && rule.statusCode <= 599
              ? Math.round(rule.statusCode)
              : 200;
          const headers =
            rule?.responseHeaders && typeof rule.responseHeaders === 'object'
              ? rule.responseHeaders
              : { 'Content-Type': 'application/json' };
          const respBody = typeof rule?.responseBody === 'string' ? rule.responseBody : '';
          const isDefault = hasDefault ? (rule?.isDefault === true ? 1 : 0) : idx === 0 ? 1 : 0;

          insertRule.run(
            randomUUID(),
            epId,
            ruleName,
            idx + 1,
            isDefault,
            statusCode,
            JSON.stringify(headers),
            respBody,
            now
          );
        });
      } else {
        insertRule.run(
          randomUUID(),
          epId,
          'Default Response',
          1,
          1,
          200,
          JSON.stringify({ 'Content-Type': 'application/json' }),
          JSON.stringify({ ok: true, message: 'Mock response' }, null, 2),
          now
        );
      }
      importedCount++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return c.json({ error: err instanceof Error ? err.message : 'Import failed' }, 500);
  }

  return c.json({ importedCount }, 201);
});

app.get('/api/projects/:projectId/folders', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const rows = db
    .prepare('SELECT name FROM folders WHERE project_id = ? ORDER BY name ASC')
    .all(projectId) as { name: string }[];
  return c.json(rows.map((r) => r.name));
});

app.post('/api/projects/:projectId/folders', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return c.json({ error: 'Folder name is required' }, 400);
  }
  const existing = db
    .prepare('SELECT id FROM folders WHERE project_id = ? AND name = ?')
    .get(projectId, name);
  if (existing) {
    return c.json({ error: `Folder "${name}" already exists` }, 409);
  }
  db.prepare('INSERT INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)').run(
    randomUUID(),
    projectId,
    name,
    new Date().toISOString()
  );
  return c.json({ name }, 201);
});

app.patch('/api/projects/:projectId/folders/rename', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const oldName = typeof body?.oldName === 'string' ? body.oldName.trim().replace(/^\/+|\/+$/g, '') : '';
  const newName = typeof body?.newName === 'string' ? body.newName.trim().replace(/^\/+|\/+$/g, '') : '';
  if (!oldName || !newName) {
    return c.json({ error: 'Both oldName and newName are required' }, 400);
  }
  if (oldName === newName) {
    return c.json({ renamed: true, oldName, newName });
  }

  const oldPrefix = `${oldName}/`;
  const oldLen = Array.from(oldName).length;
  const prefixLen = Array.from(oldPrefix).length;

  db.prepare(
    'UPDATE OR IGNORE folders SET name = ? || substr(name, ?) WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)'
  ).run(newName, oldLen + 1, projectId, oldName, prefixLen, oldPrefix);
  if (!newName.startsWith(oldPrefix)) {
    db.prepare(
      'DELETE FROM folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)'
    ).run(projectId, oldName, prefixLen, oldPrefix);
  }
  db.prepare(
    'UPDATE endpoints SET folder = ? || substr(folder, ?) WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)'
  ).run(newName, oldLen + 1, projectId, oldName, prefixLen, oldPrefix);
  return c.json({ renamed: true, oldName, newName });
});

app.delete('/api/projects/:projectId/folders', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const folderName =
    typeof body?.folderName === 'string' ? body.folderName.trim().replace(/^\/+|\/+$/g, '') : '';
  if (!folderName) {
    return c.json({ error: 'folderName is required' }, 400);
  }

  const prefix = `${folderName}/`;
  const prefixLen = Array.from(prefix).length;

  db.prepare(
    'DELETE FROM folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)'
  ).run(projectId, folderName, prefixLen, prefix);
  const info = db
    .prepare(
      'DELETE FROM endpoints WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)'
    )
    .run(projectId, folderName, prefixLen, prefix);
  return c.json({ deleted: true, deletedEndpoints: info.changes });
});

// ---------------------------------------------------------------------------
// Management API: Response Rules
// ---------------------------------------------------------------------------
app.get('/api/endpoints/:endpointId/rules', (c) => {
  const userId = c.get('userId');
  const endpointId = c.req.param('endpointId');
  if (!getOwnedEndpoint(endpointId, userId)) {
    return c.json({ error: 'Endpoint not found' }, 404);
  }
  const rows = db
    .prepare('SELECT * FROM response_rules WHERE endpoint_id = ? ORDER BY is_default ASC, priority ASC, created_at ASC')
    .all(endpointId) as Record<string, unknown>[];
  return c.json(rows.map(mapRule));
});

app.post('/api/endpoints/:endpointId/rules', async (c) => {
  const userId = c.get('userId');
  const endpointId = c.req.param('endpointId');
  const ep = getOwnedEndpoint(endpointId, userId);
  if (!ep) {
    return c.json({ error: 'Endpoint not found' }, 404);
  }

  const body = await c.req.json().catch(() => ({}));
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(priority), 0) as maxP FROM response_rules WHERE endpoint_id = ?')
    .get(endpointId) as { maxP: number };

  const id = randomUUID();
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'New Response Rule';
  const priority = typeof body.priority === 'number' ? body.priority : maxRow.maxP + 1;
  const isDefault = body.isDefault ? 1 : 0;
  const matchMode = body.matchMode === 'any' ? 'any' : 'all';
  const matchHeaders = JSON.stringify(Array.isArray(body.matchHeaders) ? body.matchHeaders : []);
  const matchQuery = JSON.stringify(Array.isArray(body.matchQuery) ? body.matchQuery : []);
  const matchBody = JSON.stringify(Array.isArray(body.matchBody) ? body.matchBody : []);
  const statusCode = typeof body.statusCode === 'number' ? body.statusCode : 200;
  const responseHeaders = JSON.stringify(
    body.responseHeaders && typeof body.responseHeaders === 'object'
      ? body.responseHeaders
      : { 'Content-Type': 'application/json' }
  );
  const responseBody = typeof body.responseBody === 'string' ? body.responseBody : '{}';
  // Delay disabled by default
  const delayEnabled = body.delayEnabled === true ? 1 : 0;
  const delayMs =
    typeof body.delayMs === 'number' && body.delayMs >= 0
      ? Math.min(Math.round(body.delayMs), 30000)
      : 0;
  const now = new Date().toISOString();

  if (isDefault === 1) {
    db.prepare('UPDATE response_rules SET is_default = 0 WHERE endpoint_id = ?').run(endpointId);
  }

  db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    endpointId,
    name,
    priority,
    isDefault,
    matchMode,
    matchHeaders,
    matchQuery,
    matchBody,
    statusCode,
    responseHeaders,
    responseBody,
    delayEnabled,
    delayMs,
    now
  );

  const created = db.prepare('SELECT * FROM response_rules WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  return c.json(mapRule(created), 201);
});

app.patch('/api/rules/:ruleId', async (c) => {
  const userId = c.get('userId');
  const ruleId = c.req.param('ruleId');
  const existingRow = getOwnedRule(ruleId, userId);
  if (!existingRow) {
    return c.json({ error: 'Rule not found' }, 404);
  }

  const existing = mapRule(existingRow);
  const body = await c.req.json().catch(() => ({}));

  const name = typeof body.name === 'string' ? body.name.trim() || existing.name : existing.name;
  const priority = typeof body.priority === 'number' ? body.priority : existing.priority;
  const isDefault = typeof body.isDefault === 'boolean' ? (body.isDefault ? 1 : 0) : existing.isDefault ? 1 : 0;
  const matchMode = body.matchMode === 'any' || body.matchMode === 'all' ? body.matchMode : existing.matchMode;
  const matchHeaders = Array.isArray(body.matchHeaders) ? body.matchHeaders : existing.matchHeaders;
  const matchQuery = Array.isArray(body.matchQuery) ? body.matchQuery : existing.matchQuery;
  const matchBody = Array.isArray(body.matchBody) ? body.matchBody : existing.matchBody;
  const statusCode =
    typeof body.statusCode === 'number' && body.statusCode >= 100 && body.statusCode <= 599
      ? Math.round(body.statusCode)
      : existing.statusCode;
  const responseHeaders =
    body.responseHeaders && typeof body.responseHeaders === 'object'
      ? body.responseHeaders
      : existing.responseHeaders;
  const responseBody = typeof body.responseBody === 'string' ? body.responseBody : existing.responseBody;
  const delayEnabled =
    typeof body.delayEnabled === 'boolean'
      ? body.delayEnabled
        ? 1
        : 0
      : existing.delayEnabled
        ? 1
        : 0;
  const delayMs =
    typeof body.delayMs === 'number' && body.delayMs >= 0
      ? Math.min(Math.round(body.delayMs), 30000)
      : existing.delayMs;

  if (isDefault === 1) {
    db.prepare('UPDATE response_rules SET is_default = 0 WHERE endpoint_id = ? AND id != ?').run(
      existing.endpointId,
      ruleId
    );
  }

  db.prepare(
    `UPDATE response_rules
     SET name = ?, priority = ?, is_default = ?, match_mode = ?, match_headers = ?, match_query = ?, match_body = ?,
         status_code = ?, response_headers = ?, response_body = ?, delay_enabled = ?, delay_ms = ?
     WHERE id = ?`
  ).run(
    name,
    priority,
    isDefault,
    matchMode,
    JSON.stringify(matchHeaders),
    JSON.stringify(matchQuery),
    JSON.stringify(matchBody),
    statusCode,
    JSON.stringify(responseHeaders),
    responseBody,
    delayEnabled,
    delayMs,
    ruleId
  );

  const updated = db.prepare('SELECT * FROM response_rules WHERE id = ?').get(ruleId) as Record<
    string,
    unknown
  >;
  return c.json(mapRule(updated));
});

app.delete('/api/rules/:ruleId', (c) => {
  const userId = c.get('userId');
  const ruleId = c.req.param('ruleId');
  if (!getOwnedRule(ruleId, userId)) {
    return c.json({ error: 'Rule not found' }, 404);
  }
  const info = db.prepare('DELETE FROM response_rules WHERE id = ?').run(ruleId);
  if (info.changes === 0) {
    return c.json({ error: 'Rule not found' }, 404);
  }
  return c.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Management API: Logs & Live SSE Stream
// ---------------------------------------------------------------------------
app.get('/api/projects/:projectId/logs', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const limit = Math.min(Number(c.req.query('limit') ?? 100), 2000);
  const source = c.req.query('source') === 'http_client' ? 'http_client' : 'mock';
  const settings = readSettings(activePort);
  if (settings.logStorageMode === 'memory') {
    const list = memoryLogs.get(`${projectId}:${source}`) ?? [];
    return c.json(list.slice(0, limit));
  }
  if ((settings.logRetentionDays ?? 0) > 0) {
    const cutoff = new Date(
      Date.now() - (settings.logRetentionDays ?? 0) * 86_400_000
    ).toISOString();
    db.prepare(
      'DELETE FROM request_logs WHERE project_id = ? AND source = ? AND created_at < ?'
    ).run(projectId, source, cutoff);
  }
  const rows = db
    .prepare(
      'SELECT * FROM request_logs WHERE project_id = ? AND source = ? ORDER BY created_at DESC LIMIT ?'
    )
    .all(projectId, source, limit) as Record<string, unknown>[];
  return c.json(rows.map(mapLog));
});

app.delete('/api/projects/:projectId/logs', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const source = c.req.query('source') === 'http_client' ? 'http_client' : 'mock';
  memoryLogs.delete(`${projectId}:${source}`);
  db.prepare('DELETE FROM request_logs WHERE project_id = ? AND source = ?').run(projectId, source);
  try {
    db.exec('VACUUM;');
  } catch {
    // Ignore VACUUM errors if busy
  }
  return c.json({ cleared: true });
});

app.get('/api/projects/:projectId/logs/stream', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const source = c.req.query('source') === 'http_client' ? 'http_client' : 'mock';
  return streamSSE(c, async (stream) => {
    const unsubscribe = subscribeProjectLogs(projectId, (log) => {
      if ((log.source ?? 'mock') !== source) return;
      stream.writeSSE({
        event: 'log',
        data: JSON.stringify(log),
      });
    });

    const keepAlive = setInterval(() => {
      stream.writeSSE({ event: 'ping', data: 'ok' }).catch(() => {});
    }, 20000);

    stream.onAbort(() => {
      clearInterval(keepAlive);
      unsubscribe();
    });

    // Keep connection open until aborted
    await new Promise<void>((resolve) => {
      stream.onAbort(() => resolve());
    });
  });
});

// ---------------------------------------------------------------------------
// HTTP Client: Execute Proxy, Environments & Saved Requests
// ---------------------------------------------------------------------------
app.post('/api/http-client/execute', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => null);
  const projectId = typeof body?.projectId === 'string' ? body.projectId.trim() : '';
  const url = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!url || !/^https?:\/\//i.test(url)) {
    return c.json({ error: 'Valid http:// or https:// URL is required' }, 400);
  }

  const method = typeof body?.method === 'string' ? body.method.toUpperCase() : 'GET';
  const rawHeaders =
    body?.headers && typeof body.headers === 'object'
      ? (body.headers as Record<string, string>)
      : {};
  const reqBody = typeof body?.body === 'string' ? body.body : '';
  const bodyBuf =
    method !== 'GET' && method !== 'HEAD' && reqBody.length > 0
      ? Buffer.from(reqBody, 'utf-8')
      : null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Invalid URL' }, 400);
  }

  const forwardHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    const lower = k.toLowerCase();
    if (
      lower === 'host' ||
      lower === 'connection' ||
      lower === 'content-length' ||
      lower === 'transfer-encoding' ||
      lower === 'accept-encoding'
    ) {
      continue;
    }
    forwardHeaders[k] = String(v);
  }
  if (bodyBuf) {
    forwardHeaders['content-length'] = String(bodyBuf.byteLength);
  }

  const start = Date.now();
  const isHttps = parsedUrl.protocol === 'https:';
  const client = isHttps ? https : http;

  const result = await new Promise<{
    ok: boolean;
    status: number;
    statusText: string;
    headers: Record<string, string>;
    body: string;
    durationMs: number;
    sizeBytes: number;
    error?: string;
  }>((resolve) => {
    const req = client.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : isHttps ? 443 : 80,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method,
        headers: forwardHeaders,
        timeout: 60000,
        ...(isHttps ? { rejectUnauthorized: false } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        });
        res.on('end', () => {
          const rawBuf = Buffer.concat(chunks);
          const rawEnc = res.headers['content-encoding'];
          const encStr = Array.isArray(rawEnc) ? rawEnc[0] : rawEnc;
          const { buffer: finalBuf } = decompressBodyIfNeeded(rawBuf, encStr);
          const respHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v !== undefined) {
              respHeaders[k] = Array.isArray(v) ? v.join(', ') : v;
            }
          }
          resolve({
            ok: true,
            status: res.statusCode ?? 200,
            statusText: res.statusMessage ?? '',
            headers: respHeaders,
            body: finalBuf.toString('utf-8'),
            durationMs: Date.now() - start,
            sizeBytes: finalBuf.byteLength,
          });
        });
        res.on('error', (err) => {
          resolve({
            ok: false,
            status: 0,
            statusText: 'Network Error',
            headers: {},
            body: '',
            durationMs: Date.now() - start,
            sizeBytes: 0,
            error: err.message,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out after 60000ms'));
    });
    req.on('error', (err) => {
      resolve({
        ok: false,
        status: 0,
        statusText: 'Network Error',
        headers: {},
        body: '',
        durationMs: Date.now() - start,
        sizeBytes: 0,
        error: err.message,
      });
    });
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });

  if (projectId && getOwnedProject(projectId, userId)) {
    const logId = randomUUID();
    const createdAt = new Date().toISOString();
    const ruleName = result.ok
      ? `HTTP Client -> ${url}`
      : `HTTP Client Failed -> ${url}`;
    const loggedBody = result.ok ? result.body : (result.error ?? 'Network Error');
    recordProjectLog({
      id: logId,
      projectId,
      source: 'http_client',
      endpointId: null,
      ruleId: null,
      ruleName,
      method,
      path: parsedUrl.pathname || '/',
      fullUrl: url,
      requestHeaders: rawHeaders,
      requestQuery: {},
      requestBody: reqBody,
      responseStatus: result.status,
      responseHeaders: result.headers,
      responseBody: loggedBody,
      delayMs: 0,
      durationMs: result.durationMs,
      matched: result.ok,
      createdAt,
    });
  }

  return c.json(result);
});

app.get('/api/projects/:projectId/environments', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const rows = db
    .prepare('SELECT * FROM environments WHERE project_id = ? ORDER BY created_at ASC')
    .all(projectId) as Record<string, unknown>[];
  return c.json(rows.map(mapEnvironment));
});

app.post('/api/projects/:projectId/environments', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const body = await c.req.json().catch(() => ({}));
  const id = randomUUID();
  const name =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim()
      : 'Default Environment';
  const variables = JSON.stringify(Array.isArray(body.variables) ? body.variables : []);
  const isActive = body.isActive === true ? 1 : 0;
  const now = new Date().toISOString();

  if (isActive === 1) {
    db.prepare('UPDATE environments SET is_active = 0 WHERE project_id = ?').run(projectId);
  }
  db.prepare(
    'INSERT INTO environments (id, project_id, name, variables, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, projectId, name, variables, isActive, now);

  const created = db.prepare('SELECT * FROM environments WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  return c.json(mapEnvironment(created), 201);
});

app.patch('/api/environments/:envId', async (c) => {
  const userId = c.get('userId');
  const envId = c.req.param('envId');
  const existingRow = db
    .prepare(
      'SELECT e.* FROM environments e JOIN projects p ON p.id = e.project_id WHERE e.id = ? AND p.owner_id = ?'
    )
    .get(envId, userId) as Record<string, unknown> | undefined;
  if (!existingRow) {
    return c.json({ error: 'Environment not found' }, 404);
  }
  const existing = mapEnvironment(existingRow);
  const body = await c.req.json().catch(() => ({}));
  const name =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name;
  const variables = Array.isArray(body.variables) ? body.variables : existing.variables;
  const isActive =
    typeof body.isActive === 'boolean' ? (body.isActive ? 1 : 0) : existing.isActive ? 1 : 0;

  if (isActive === 1) {
    db.prepare('UPDATE environments SET is_active = 0 WHERE project_id = ? AND id != ?').run(
      existing.projectId,
      envId
    );
  }
  db.prepare('UPDATE environments SET name = ?, variables = ?, is_active = ? WHERE id = ?').run(
    name,
    JSON.stringify(variables),
    isActive,
    envId
  );

  const updated = db.prepare('SELECT * FROM environments WHERE id = ?').get(envId) as Record<
    string,
    unknown
  >;
  return c.json(mapEnvironment(updated));
});

app.delete('/api/environments/:envId', (c) => {
  const userId = c.get('userId');
  const envId = c.req.param('envId');
  const info = db
    .prepare(
      'DELETE FROM environments WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)'
    )
    .run(envId, userId);
  if (info.changes === 0) {
    return c.json({ error: 'Environment not found' }, 404);
  }
  return c.json({ deleted: true });
});

app.get('/api/projects/:projectId/http-requests', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const rows = db
    .prepare('SELECT * FROM http_requests WHERE project_id = ? ORDER BY position ASC, created_at ASC')
    .all(projectId) as Record<string, unknown>[];
  return c.json(rows.map(mapHttpRequest));
});

app.post('/api/projects/:projectId/http-requests', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const body = await c.req.json().catch(() => ({}));
  const id = randomUUID();
  const folder = typeof body.folder === 'string' ? body.folder.trim() : '';
  const name =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'New Request';
  const method = typeof body.method === 'string' ? body.method.toUpperCase() : 'GET';
  const url = typeof body.url === 'string' ? body.url : '';
  const paramsJson = JSON.stringify(Array.isArray(body.params) ? body.params : []);
  const headersJson = JSON.stringify(Array.isArray(body.headers) ? body.headers : []);
  const authJson = JSON.stringify(
    body.auth && typeof body.auth === 'object' ? body.auth : { type: 'none' }
  );
  const bodyType = typeof body.bodyType === 'string' ? body.bodyType : 'none';
  const reqBody = typeof body.body === 'string' ? body.body : '';
  const preRequestScript =
    typeof body.preRequestScript === 'string' ? body.preRequestScript : '';
  const testScript = typeof body.testScript === 'string' ? body.testScript : '';
  const now = new Date().toISOString();

  const maxPosRow = db
    .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM http_requests WHERE project_id = ?')
    .get(projectId) as { maxPos: number };
  const position = maxPosRow.maxPos + 1;

  db.prepare(
    'INSERT INTO http_requests (id, project_id, folder, position, name, method, url, params, headers, auth, body_type, body, pre_request_script, test_script, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    projectId,
    folder,
    position,
    name,
    method,
    url,
    paramsJson,
    headersJson,
    authJson,
    bodyType,
    reqBody,
    preRequestScript,
    testScript,
    now,
    now
  );
  if (folder) {
    db.prepare(
      'INSERT OR IGNORE INTO http_folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
    ).run(randomUUID(), projectId, folder, now);
  }

  const created = db.prepare('SELECT * FROM http_requests WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  return c.json(mapHttpRequest(created), 201);
});

app.patch('/api/http-requests/:requestId', async (c) => {
  const userId = c.get('userId');
  const requestId = c.req.param('requestId');
  const existingRow = db
    .prepare(
      'SELECT r.* FROM http_requests r JOIN projects p ON p.id = r.project_id WHERE r.id = ? AND p.owner_id = ?'
    )
    .get(requestId, userId) as Record<string, unknown> | undefined;
  if (!existingRow) {
    return c.json({ error: 'HTTP request not found' }, 404);
  }
  const existing = mapHttpRequest(existingRow);
  const body = await c.req.json().catch(() => ({}));
  const folder = typeof body.folder === 'string' ? body.folder.trim() : existing.folder;
  const name =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name;
  const method =
    typeof body.method === 'string' ? body.method.toUpperCase() : existing.method;
  const url = typeof body.url === 'string' ? body.url : existing.url;
  const paramsVal = Array.isArray(body.params) ? body.params : existing.params;
  const headersVal = Array.isArray(body.headers) ? body.headers : existing.headers;
  const authVal = body.auth && typeof body.auth === 'object' ? body.auth : existing.auth;
  const bodyType = typeof body.bodyType === 'string' ? body.bodyType : existing.bodyType;
  const reqBody = typeof body.body === 'string' ? body.body : existing.body;
  const preRequestScript =
    typeof body.preRequestScript === 'string'
      ? body.preRequestScript
      : existing.preRequestScript;
  const testScript =
    typeof body.testScript === 'string' ? body.testScript : existing.testScript;
  const now = new Date().toISOString();

  db.prepare(
    'UPDATE http_requests SET folder = ?, name = ?, method = ?, url = ?, params = ?, headers = ?, auth = ?, body_type = ?, body = ?, pre_request_script = ?, test_script = ?, updated_at = ? WHERE id = ?'
  ).run(
    folder,
    name,
    method,
    url,
    JSON.stringify(paramsVal),
    JSON.stringify(headersVal),
    JSON.stringify(authVal),
    bodyType,
    reqBody,
    preRequestScript,
    testScript,
    now,
    requestId
  );

  if (folder) {
    db.prepare(
      'INSERT OR IGNORE INTO http_folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
    ).run(randomUUID(), existing.projectId, folder, now);
  }

  const updated = db.prepare('SELECT * FROM http_requests WHERE id = ?').get(requestId) as Record<
    string,
    unknown
  >;
  return c.json(mapHttpRequest(updated));
});

app.delete('/api/http-requests/:requestId', (c) => {
  const userId = c.get('userId');
  const requestId = c.req.param('requestId');
  const info = db
    .prepare(
      'DELETE FROM http_requests WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)'
    )
    .run(requestId, userId);
  if (info.changes === 0) {
    return c.json({ error: 'HTTP request not found' }, 404);
  }
  return c.json({ deleted: true });
});

function parseHeadersJson(raw: unknown): Record<string, string> {
  try {
    const parsed = JSON.parse(String(raw || '{}'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function mapHttpExample(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    httpRequestId: String(row.http_request_id),
    projectId: String(row.project_id),
    name: String(row.name),
    method: String(row.method),
    url: String(row.url),
    requestHeaders: parseHeadersJson(row.request_headers),
    requestBody: String(row.request_body ?? ''),
    statusCode: Number(row.status_code ?? 200),
    statusText: String(row.status_text ?? 'OK'),
    responseHeaders: parseHeadersJson(row.response_headers),
    responseBody: String(row.response_body ?? ''),
    createdAt: String(row.created_at),
  };
}

app.get('/api/projects/:projectId/http-examples', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const rows = db
    .prepare('SELECT * FROM http_examples WHERE project_id = ? ORDER BY created_at ASC')
    .all(projectId) as Record<string, unknown>[];
  return c.json(rows.map(mapHttpExample));
});

app.post('/api/http-requests/:requestId/examples', async (c) => {
  const userId = c.get('userId');
  const requestId = c.req.param('requestId');
  const reqRow = db
    .prepare(
      'SELECT r.* FROM http_requests r JOIN projects p ON p.id = r.project_id WHERE r.id = ? AND p.owner_id = ?'
    )
    .get(requestId, userId) as Record<string, unknown> | undefined;
  if (!reqRow) {
    return c.json({ error: 'HTTP request not found' }, 404);
  }
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : 'Example';
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO http_examples (id, http_request_id, project_id, name, method, url, request_headers, request_body, status_code, status_text, response_headers, response_body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    requestId,
    String(reqRow.project_id),
    name,
    typeof body?.method === 'string' ? body.method : String(reqRow.method),
    typeof body?.url === 'string' ? body.url : String(reqRow.url),
    JSON.stringify(body?.requestHeaders ?? {}),
    typeof body?.requestBody === 'string' ? body.requestBody : '',
    typeof body?.statusCode === 'number' ? body.statusCode : 200,
    typeof body?.statusText === 'string' ? body.statusText : 'OK',
    JSON.stringify(body?.responseHeaders ?? {}),
    typeof body?.responseBody === 'string' ? body.responseBody : '',
    now
  );
  const created = db.prepare('SELECT * FROM http_examples WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  return c.json(mapHttpExample(created), 201);
});

app.patch('/api/http-examples/:exampleId', async (c) => {
  const userId = c.get('userId');
  const exampleId = c.req.param('exampleId');
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return c.json({ error: 'name is required' }, 400);
  }
  const info = db
    .prepare(
      'UPDATE http_examples SET name = ? WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)'
    )
    .run(name, exampleId, userId);
  if (info.changes === 0) {
    return c.json({ error: 'Example not found' }, 404);
  }
  const updated = db.prepare('SELECT * FROM http_examples WHERE id = ?').get(exampleId) as Record<
    string,
    unknown
  >;
  return c.json(mapHttpExample(updated));
});

app.delete('/api/http-examples/:exampleId', (c) => {
  const userId = c.get('userId');
  const exampleId = c.req.param('exampleId');
  const info = db
    .prepare(
      'DELETE FROM http_examples WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)'
    )
    .run(exampleId, userId);
  if (info.changes === 0) {
    return c.json({ error: 'Example not found' }, 404);
  }
  return c.json({ deleted: true });
});

function getDefaultExportDir(): string {
  const downloads = path.join(os.homedir(), 'Downloads');
  return fs.existsSync(downloads) ? downloads : os.homedir();
}

app.get('/api/export/default-dir', (c) => {
  return c.json({ dir: getDefaultExportDir() });
});

app.post('/api/export/pick-path', async (c) => {
  const body = await c.req.json().catch(() => null);
  const rawName =
    typeof body?.defaultName === 'string' && body.defaultName.trim()
      ? body.defaultName.trim()
      : 'collection.postman_collection.json';
  const safeName = rawName.replace(/["\\]/g, '');

  const runPicker = (): Promise<{ filePath: string | null; cancelled: boolean }> =>
    new Promise((resolve) => {
      if (process.platform === 'darwin') {
        const script = `POSIX path of (choose file name with prompt "Save JSON Export" default name "${safeName}")`;
        execFile('osascript', ['-e', script], (err, stdout) => {
          if (err) {
            resolve({ filePath: null, cancelled: true });
            return;
          }
          const picked = stdout.trim();
          resolve({ filePath: picked || null, cancelled: !picked });
        });
      } else if (process.platform === 'win32') {
        const ps = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.SaveFileDialog; $d.Filter = 'JSON files (*.json)|*.json|All files (*.*)|*.*'; $d.FileName = '${safeName.replace(/'/g, "''")}'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }`;
        execFile('powershell', ['-NoProfile', '-Command', ps], (err, stdout) => {
          if (err) {
            resolve({ filePath: null, cancelled: true });
            return;
          }
          const picked = stdout.trim();
          resolve({ filePath: picked || null, cancelled: !picked });
        });
      } else {
        execFile(
          'zenity',
          ['--file-selection', '--save', '--confirm-overwrite', `--filename=${safeName}`],
          (err, stdout) => {
            if (err) {
              resolve({ filePath: null, cancelled: true });
              return;
            }
            const picked = stdout.trim();
            resolve({ filePath: picked || null, cancelled: !picked });
          }
        );
      }
    });

  const result = await runPicker();
  return c.json(result);
});

app.post('/api/export/save-file', async (c) => {
  const body = await c.req.json().catch(() => null);
  const rawPath = typeof body?.filePath === 'string' ? body.filePath.trim() : '';
  const content = typeof body?.content === 'string' ? body.content : '';
  if (!rawPath) {
    return c.json({ error: 'filePath is required' }, 400);
  }
  const expanded = rawPath.startsWith('~/')
    ? path.join(os.homedir(), rawPath.slice(2))
    : rawPath;
  const resolved = path.resolve(expanded);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, content, 'utf-8');
  return c.json({ saved: true, path: resolved });
});

app.put('/api/projects/:projectId/http-requests/reorder', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const body = await c.req.json().catch(() => null);
  const items = Array.isArray(body?.items) ? body.items : null;
  if (!items) {
    return c.json({ error: 'items array is required' }, 400);
  }
  const stmt = db.prepare(
    'UPDATE http_requests SET folder = ?, position = ? WHERE id = ? AND project_id = ?'
  );
  for (const item of items) {
    if (item && typeof item.id === 'string' && typeof item.position === 'number') {
      const folder = typeof item.folder === 'string' ? item.folder.trim() : '';
      stmt.run(folder, Math.round(item.position), item.id, projectId);
    }
  }
  return c.json({ reordered: true });
});

app.get('/api/projects/:projectId/http-folders', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const rows = db
    .prepare('SELECT name FROM http_folders WHERE project_id = ? ORDER BY name ASC')
    .all(projectId) as { name: string }[];
  return c.json(rows.map((r) => r.name));
});

app.post('/api/projects/:projectId/http-folders', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return c.json({ error: 'Folder name is required' }, 400);
  }
  const existing = db
    .prepare('SELECT id FROM http_folders WHERE project_id = ? AND name = ?')
    .get(projectId, name);
  if (existing) {
    return c.json({ error: `Folder "${name}" already exists` }, 409);
  }
  db.prepare(
    'INSERT INTO http_folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
  ).run(randomUUID(), projectId, name, new Date().toISOString());
  return c.json({ name }, 201);
});

app.patch('/api/projects/:projectId/http-folders/rename', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const body = await c.req.json().catch(() => null);
  const oldName = typeof body?.oldName === 'string' ? body.oldName.trim().replace(/^\/+|\/+$/g, '') : '';
  const newName = typeof body?.newName === 'string' ? body.newName.trim().replace(/^\/+|\/+$/g, '') : '';
  if (!oldName || !newName) {
    return c.json({ error: 'Both oldName and newName are required' }, 400);
  }
  if (oldName === newName) {
    return c.json({ renamed: true, oldName, newName });
  }
  const oldPrefix = `${oldName}/`;
  const oldLen = Array.from(oldName).length;
  const prefixLen = Array.from(oldPrefix).length;

  db.prepare(
    'UPDATE OR IGNORE http_folders SET name = ? || substr(name, ?) WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)'
  ).run(newName, oldLen + 1, projectId, oldName, prefixLen, oldPrefix);
  if (!newName.startsWith(oldPrefix)) {
    db.prepare(
      'DELETE FROM http_folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)'
    ).run(projectId, oldName, prefixLen, oldPrefix);
  }
  db.prepare(
    'UPDATE http_requests SET folder = ? || substr(folder, ?) WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)'
  ).run(newName, oldLen + 1, projectId, oldName, prefixLen, oldPrefix);
  return c.json({ renamed: true, oldName, newName });
});

app.delete('/api/projects/:projectId/http-folders', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  const body = await c.req.json().catch(() => null);
  const folderName =
    typeof body?.folderName === 'string' ? body.folderName.trim().replace(/^\/+|\/+$/g, '') : '';
  if (!folderName) {
    return c.json({ error: 'folderName is required' }, 400);
  }
  const prefix = `${folderName}/`;
  const prefixLen = Array.from(prefix).length;

  db.prepare(
    'DELETE FROM http_folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)'
  ).run(projectId, folderName, prefixLen, prefix);
  const info = db
    .prepare(
      'DELETE FROM http_requests WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)'
    )
    .run(projectId, folderName, prefixLen, prefix);
  return c.json({ deleted: true, deletedRequests: info.changes });
});

function decompressBodyIfNeeded(
  buffer: Buffer,
  contentEncoding?: string
): { buffer: Buffer; decompressed: boolean } {
  const enc = (contentEncoding ?? '').toLowerCase().trim();
  if (!enc || buffer.byteLength === 0) {
    return { buffer, decompressed: false };
  }
  try {
    if (enc === 'gzip' || enc === 'x-gzip') {
      return { buffer: zlib.gunzipSync(buffer), decompressed: true };
    }
    if (enc === 'deflate') {
      try {
        return { buffer: zlib.inflateSync(buffer), decompressed: true };
      } catch {
        return { buffer: zlib.inflateRawSync(buffer), decompressed: true };
      }
    }
    if (enc === 'br') {
      return { buffer: zlib.brotliDecompressSync(buffer), decompressed: true };
    }
  } catch {
    // Fallback to raw buffer if decompression fails
  }
  return { buffer, decompressed: false };
}

async function forwardPassthroughRequest(params: {
  baseTarget: string;
  mockPath: string;
  search: string;
  method: string;
  requestHeaders: Record<string, string>;
  rawBodyBuffer: ArrayBuffer | null;
  labelPrefix: string;
}): Promise<{
  matched: boolean;
  ruleName: string;
  statusCode: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  responseBodyBuffer: Buffer | null;
  targetUrl: string;
}> {
  const targetUrl = `${params.baseTarget}${params.mockPath}${params.search}`;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch (err) {
    return {
      matched: false,
      ruleName: `${params.labelPrefix} Failed -> ${targetUrl}`,
      statusCode: 502,
      responseHeaders: { 'Content-Type': 'application/json' },
      responseBody: JSON.stringify(
        {
          error: 'PASSTHROUGH_INVALID_URL',
          message: err instanceof Error ? err.message : 'Invalid target URL',
          targetUrl,
        },
        null,
        2
      ),
      responseBodyBuffer: null,
      targetUrl,
    };
  }

  const forwardHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.requestHeaders)) {
    const lower = k.toLowerCase();
    if (
      lower === 'host' ||
      lower === 'connection' ||
      lower === 'keep-alive' ||
      lower === 'proxy-authenticate' ||
      lower === 'proxy-authorization' ||
      lower === 'te' ||
      lower === 'trailers' ||
      lower === 'content-length' ||
      lower === 'transfer-encoding' ||
      lower === 'upgrade' ||
      lower === 'expect' ||
      lower === 'accept-encoding'
    ) {
      continue;
    }
    forwardHeaders[k] = v;
  }

  const hasBody =
    params.method !== 'GET' &&
    params.method !== 'HEAD' &&
    params.rawBodyBuffer !== null &&
    params.rawBodyBuffer.byteLength > 0;
  const bodyBuffer = hasBody && params.rawBodyBuffer ? Buffer.from(params.rawBodyBuffer) : null;
  if (bodyBuffer) {
    forwardHeaders['content-length'] = String(bodyBuffer.byteLength);
  }

  const isHttps = parsedUrl.protocol === 'https:';
  const client = isHttps ? https : http;

  return new Promise((resolve) => {
    const req = client.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : isHttps ? 443 : 80,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: params.method,
        headers: forwardHeaders,
        timeout: 60000,
        ...(isHttps ? { rejectUnauthorized: false } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        });

        res.on('end', () => {
          const statusCode = res.statusCode ?? 502;
          const rawResBuffer = Buffer.concat(chunks);
          const rawEncoding = res.headers['content-encoding'];
          const encodingStr = Array.isArray(rawEncoding) ? rawEncoding[0] : rawEncoding;
          const { buffer: finalBuffer, decompressed } = decompressBodyIfNeeded(
            rawResBuffer,
            encodingStr
          );

          const upstreamHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v === undefined) continue;
            const lower = k.toLowerCase();
            if (
              lower === 'connection' ||
              lower === 'keep-alive' ||
              lower === 'content-length' ||
              lower === 'transfer-encoding' ||
              (decompressed && lower === 'content-encoding')
            ) {
              continue;
            }
            upstreamHeaders[k] = Array.isArray(v) ? v.join(', ') : v;
          }

          const isNoBody = statusCode === 204 || statusCode === 304;
          const responseBodyBuffer = isNoBody ? null : finalBuffer;
          const responseBody = isNoBody ? '' : finalBuffer.toString('utf-8');

          resolve({
            matched: true,
            ruleName: `${params.labelPrefix} -> ${targetUrl}`,
            statusCode,
            responseHeaders: upstreamHeaders,
            responseBody,
            responseBodyBuffer,
            targetUrl,
          });
        });

        res.on('error', (err) => {
          resolve({
            matched: false,
            ruleName: `${params.labelPrefix} Failed -> ${targetUrl}`,
            statusCode: 502,
            responseHeaders: { 'Content-Type': 'application/json' },
            responseBody: JSON.stringify(
              {
                error: 'PASSTHROUGH_FAILED',
                message: err instanceof Error ? err.message : 'Upstream response error',
                targetUrl,
              },
              null,
              2
            ),
            responseBodyBuffer: null,
            targetUrl,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Upstream request timed out after 60000ms'));
    });

    req.on('error', (err: NodeJS.ErrnoException) => {
      resolve({
        matched: false,
        ruleName: `${params.labelPrefix} Failed -> ${targetUrl}`,
        statusCode: 502,
        responseHeaders: { 'Content-Type': 'application/json' },
        responseBody: JSON.stringify(
          {
            error: 'PASSTHROUGH_FAILED',
            code: err.code ?? undefined,
            message: err.message || 'Upstream request failed',
            targetUrl,
          },
          null,
          2
        ),
        responseBodyBuffer: null,
        targetUrl,
      });
    });

    if (bodyBuffer) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Mock Engine: /m/:slug and /m/:slug/*
// ---------------------------------------------------------------------------
async function handleMockRequest(c: import('hono').Context) {
  const startTime = Date.now();
  const slug = c.req.param('slug') ?? '';
  const projectRow = db.prepare('SELECT * FROM projects WHERE slug = ?').get(slug) as
    | Record<string, unknown>
    | undefined;

  if (!projectRow) {
    return c.json({ error: `Mock project "${slug}" not found` }, 404);
  }

  const project = mapProject(projectRow);
  const fullPath = c.req.path;
  const prefix = `/m/${slug}`;
  const rawMockPath = fullPath.startsWith(prefix) ? fullPath.slice(prefix.length) : fullPath;
  const mockPath = normalizePath(rawMockPath || '/');
  const method = c.req.method.toUpperCase();

  // Extract incoming headers, query, and raw body
  const requestHeaders: Record<string, string> = {};
  c.req.raw.headers.forEach((value, key) => {
    requestHeaders[key] = value;
  });

  const urlObj = new URL(c.req.url);
  const requestQuery: Record<string, string> = {};
  urlObj.searchParams.forEach((value, key) => {
    requestQuery[key] = value;
  });

  const rawBodyBuffer =
    method === 'GET' || method === 'HEAD'
      ? null
      : await c.req.arrayBuffer().catch(() => null);
  const rawBody = rawBodyBuffer ? new TextDecoder().decode(rawBodyBuffer) : '';

  const endpointRows = db
    .prepare('SELECT * FROM endpoints WHERE project_id = ?')
    .all(project.id) as Record<string, unknown>[];
  const endpoints = endpointRows.map(mapEndpoint);

  const matchedEndpoint = findBestMatchingEndpoint(endpoints, method, mockPath);

  let statusCode = 404;
  let responseHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  let responseBody = JSON.stringify(
    {
      error: 'MOCK_NOT_FOUND',
      message: `No enabled mock endpoint matched ${method} ${mockPath}`,
    },
    null,
    2
  );
  let responseBodyBuffer: Buffer | null = null;
  let matchedRuleId: string | null = null;
  let matchedRuleName: string | null = null;
  let simulatedDelayMs = 0;
  let matched = false;

  let passthroughTargetUrl: string | null = null;
  const globalSettings = readSettings(activePort);
  const defaultTargetBase = (globalSettings.defaultPassthroughUrl ?? '').trim().replace(/\/+$/, '');

  if (matchedEndpoint) {
    if (matchedEndpoint.passthrough) {
      const baseTarget =
        project.passthroughUrl.trim().replace(/\/+$/, '') || defaultTargetBase;
      if (!baseTarget || !/^https?:\/\//i.test(baseTarget)) {
        statusCode = 502;
        responseBody = JSON.stringify(
          {
            error: 'PASSTHROUGH_URL_MISSING',
            message:
              'Pass-through is enabled for this endpoint, but no valid Target URL (http/https) is configured on the project or in Settings.',
          },
          null,
          2
        );
      } else {
        const result = await forwardPassthroughRequest({
          baseTarget,
          mockPath,
          search: urlObj.search,
          method,
          requestHeaders,
          rawBodyBuffer,
          labelPrefix: 'Pass-through',
        });
        matched = result.matched;
        matchedRuleName = result.ruleName;
        statusCode = result.statusCode;
        responseHeaders = result.responseHeaders;
        responseBody = result.responseBody;
        responseBodyBuffer = result.responseBodyBuffer;
        passthroughTargetUrl = result.targetUrl;
      }
    } else {
      const ruleRows = db
        .prepare('SELECT * FROM response_rules WHERE endpoint_id = ? ORDER BY is_default ASC, priority ASC')
        .all(matchedEndpoint.id) as Record<string, unknown>[];
      const rules = ruleRows.map(mapRule);

      const matchedRule = selectMatchingRule(rules, {
        headers: requestHeaders,
        query: requestQuery,
        rawBody,
      });

      if (matchedRule) {
        matched = true;
        matchedRuleId = matchedRule.id;
        matchedRuleName = matchedRule.name;
        statusCode = matchedRule.statusCode;
        responseHeaders = { ...matchedRule.responseHeaders };
        responseBody = matchedRule.responseBody;

        if (matchedRule.delayEnabled && matchedRule.delayMs > 0) {
          simulatedDelayMs = matchedRule.delayMs;
          await new Promise((resolve) => setTimeout(resolve, simulatedDelayMs));
        }
      } else {
        responseBody = JSON.stringify(
          {
            error: 'NO_MATCHING_RULE',
            message: `Endpoint ${matchedEndpoint.method} ${matchedEndpoint.path} matched, but none of its response rules matched the request.`,
          },
          null,
          2
        );
      }
    }
  } else if (defaultTargetBase && /^https?:\/\//i.test(defaultTargetBase)) {
    const result = await forwardPassthroughRequest({
      baseTarget: defaultTargetBase,
      mockPath,
      search: urlObj.search,
      method,
      requestHeaders,
      rawBodyBuffer,
      labelPrefix: 'Default Pass-through',
    });
    matched = result.matched;
    matchedRuleName = result.ruleName;
    statusCode = result.statusCode;
    responseHeaders = result.responseHeaders;
    responseBody = result.responseBody;
    passthroughTargetUrl = result.targetUrl;
  }

  const durationMs = Date.now() - startTime;
  const logId = randomUUID();
  const createdAt = new Date().toISOString();

  recordProjectLog({
    id: logId,
    projectId: project.id,
    source: 'mock',
    endpointId: matchedEndpoint ? matchedEndpoint.id : null,
    ruleId: matchedRuleId,
    ruleName: matchedRuleName,
    method,
    path: mockPath,
    fullUrl: `${mockPath}${urlObj.search}`,
    requestHeaders,
    requestQuery,
    requestBody: rawBody,
    responseStatus: statusCode,
    responseHeaders,
    responseBody,
    delayMs: simulatedDelayMs,
    durationMs,
    matched,
    createdAt,
  });

  const headers = new Headers();
  for (const [k, v] of Object.entries(responseHeaders)) {
    try {
      headers.set(k, String(v));
    } catch {
      // Skip invalid header names/values
    }
  }
  headers.set('X-MockShare-Project', project.slug);
  if (matchedRuleName) {
    headers.set('X-MockShare-Rule', matchedRuleName);
  }
  if (passthroughTargetUrl) {
    headers.set('X-MockShare-Passthrough', passthroughTargetUrl);
  }

  // Status codes like 204/304 cannot have a body
  if (statusCode === 204 || statusCode === 304) {
    return new Response(null, { status: statusCode, headers });
  }

  return new Response(
    responseBodyBuffer ? new Uint8Array(responseBodyBuffer) : responseBody,
    { status: statusCode, headers }
  );
}

const mcpHandlers = createMcpHandlers(() => activePort);
app.post('/mcp', mcpHandlers.handlePost);
app.get('/mcp', mcpHandlers.handleGet);
app.delete('/mcp', mcpHandlers.handleDelete);

app.all('/m/:slug', handleMockRequest);
app.all('/m/:slug/*', handleMockRequest);

// ---------------------------------------------------------------------------
// Production static file serving
// ---------------------------------------------------------------------------
const clientDist = path.resolve(process.cwd(), '../client/dist');
if (fs.existsSync(clientDist)) {
  const relDist = (path.relative(process.cwd(), clientDist) || '.').replace(/\\/g, '/');
  app.use('/*', serveStatic({ root: relDist }));
  app.get('*', (c) => {
    const html = fs.readFileSync(path.join(clientDist, 'index.html'), 'utf-8');
    return c.html(html);
  });
}

let activePort = Number(process.env.PORT ?? readSettings(4783).port);
let activeServer: ReturnType<typeof serve> | null = null;

export function startServer(port = activePort) {
  activePort = port;
  const server = serve({ fetch: app.fetch, port });
  activeServer = server;
  console.log(`MockShare server listening on http://localhost:${port}`);
  return server;
}

startServer(readSettings(Number(process.env.PORT ?? 4783)).port);
