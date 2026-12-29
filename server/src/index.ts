import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';
import { db, mapEndpoint, mapLog, mapProject, mapRule, seedDemoProjectForUser } from './db.js';
import { localWorkspaceMiddleware } from './auth.js';
import { findBestMatchingEndpoint, normalizePath, selectMatchingRule } from './matcher.js';
import { readSettings, writeSettings } from './settings.js';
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

app.get('/api/settings', (c) => {
  const settings = readSettings(activePort);
  return c.json({
    port: activePort,
    isDesktop: false,
    guideSeen: Boolean(settings.guideSeen),
    defaultPassthroughUrl: settings.defaultPassthroughUrl ?? '',
  });
});

app.put('/api/settings', async (c) => {
  const body = await c.req.json().catch(() => null);
  const patch: { port?: number; guideSeen?: boolean; defaultPassthroughUrl?: string } = {};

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

  const saved = writeSettings(patch, activePort);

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
  const oldName = typeof body?.oldName === 'string' ? body.oldName.trim() : '';
  const newName = typeof body?.newName === 'string' ? body.newName.trim() : '';
  if (!oldName || !newName) {
    return c.json({ error: 'Both oldName and newName are required' }, 400);
  }

  db.prepare('UPDATE folders SET name = ? WHERE project_id = ? AND name = ?').run(
    newName,
    projectId,
    oldName
  );
  db.prepare('UPDATE endpoints SET folder = ? WHERE project_id = ? AND folder = ?').run(
    newName,
    projectId,
    oldName
  );
  return c.json({ renamed: true, oldName, newName });
});

app.delete('/api/projects/:projectId/folders', async (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const folderName = typeof body?.folderName === 'string' ? body.folderName.trim() : '';
  if (!folderName) {
    return c.json({ error: 'folderName is required' }, 400);
  }

  db.prepare('DELETE FROM folders WHERE project_id = ? AND name = ?').run(projectId, folderName);
  const info = db
    .prepare('DELETE FROM endpoints WHERE project_id = ? AND folder = ?')
    .run(projectId, folderName);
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
  const limit = Math.min(Number(c.req.query('limit') ?? 100), 500);
  const rows = db
    .prepare('SELECT * FROM request_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(projectId, limit) as Record<string, unknown>[];
  return c.json(rows.map(mapLog));
});

app.delete('/api/projects/:projectId/logs', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  db.prepare('DELETE FROM request_logs WHERE project_id = ?').run(projectId);
  return c.json({ cleared: true });
});

app.get('/api/projects/:projectId/logs/stream', (c) => {
  const userId = c.get('userId');
  const projectId = c.req.param('projectId');
  if (!getOwnedProject(projectId, userId)) {
    return c.json({ error: 'Project not found' }, 404);
  }
  return streamSSE(c, async (stream) => {
    const unsubscribe = subscribeProjectLogs(projectId, (log) => {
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

  db.prepare(
    `INSERT INTO request_logs
      (id, project_id, endpoint_id, rule_id, rule_name, method, path, full_url, request_headers, request_query, request_body, response_status, response_headers, response_body, delay_ms, duration_ms, matched, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    logId,
    project.id,
    matchedEndpoint ? matchedEndpoint.id : null,
    matchedRuleId,
    matchedRuleName,
    method,
    mockPath,
    `${mockPath}${urlObj.search}`,
    JSON.stringify(requestHeaders),
    JSON.stringify(requestQuery),
    rawBody,
    statusCode,
    JSON.stringify(responseHeaders),
    responseBody,
    simulatedDelayMs,
    durationMs,
    matched ? 1 : 0,
    createdAt
  );

  // Keep latest 500 logs per project
  db.prepare(
    `DELETE FROM request_logs WHERE project_id = ? AND id NOT IN (
      SELECT id FROM request_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 500
    )`
  ).run(project.id, project.id);

  const logEntry = mapLog(
    db.prepare('SELECT * FROM request_logs WHERE id = ?').get(logId) as Record<string, unknown>
  );
  broadcastProjectLog(logEntry);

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
