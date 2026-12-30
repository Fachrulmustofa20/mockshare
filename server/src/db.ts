import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BodyCondition,
  Endpoint,
  HeaderCondition,
  HttpMethod,
  Project,
  QueryCondition,
  RequestLog,
  ResponseRule,
} from './types.js';

export const dataDir = process.env.MOCKSHARE_DATA_DIR
  ? path.resolve(process.env.MOCKSHARE_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'mockshare.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    passthrough_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(project_id, name),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS endpoints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    folder TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    passthrough INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS response_rules (
    id TEXT PRIMARY KEY,
    endpoint_id TEXT NOT NULL,
    name TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,
    match_mode TEXT NOT NULL DEFAULT 'all',
    match_headers TEXT NOT NULL DEFAULT '[]',
    match_query TEXT NOT NULL DEFAULT '[]',
    match_body TEXT NOT NULL DEFAULT '[]',
    status_code INTEGER NOT NULL DEFAULT 200,
    response_headers TEXT NOT NULL DEFAULT '{}',
    response_body TEXT NOT NULL DEFAULT '',
    delay_enabled INTEGER NOT NULL DEFAULT 0,
    delay_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (endpoint_id) REFERENCES endpoints(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS request_logs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'mock',
    endpoint_id TEXT,
    rule_id TEXT,
    rule_name TEXT,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    full_url TEXT NOT NULL,
    request_headers TEXT NOT NULL DEFAULT '{}',
    request_query TEXT NOT NULL DEFAULT '{}',
    request_body TEXT NOT NULL DEFAULT '',
    response_status INTEGER NOT NULL,
    response_headers TEXT NOT NULL DEFAULT '{}',
    response_body TEXT NOT NULL DEFAULT '',
    delay_ms INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    matched INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_endpoints_project ON endpoints(project_id);
  CREATE INDEX IF NOT EXISTS idx_rules_endpoint ON response_rules(endpoint_id, priority);
  CREATE INDEX IF NOT EXISTS idx_logs_project_created ON request_logs(project_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS environments (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    variables TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS http_folders (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(project_id, name),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS http_requests (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    folder TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    method TEXT NOT NULL DEFAULT 'GET',
    url TEXT NOT NULL DEFAULT '',
    params TEXT NOT NULL DEFAULT '[]',
    headers TEXT NOT NULL DEFAULT '[]',
    auth TEXT NOT NULL DEFAULT '{}',
    body_type TEXT NOT NULL DEFAULT 'none',
    body TEXT NOT NULL DEFAULT '',
    pre_request_script TEXT NOT NULL DEFAULT '',
    test_script TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS http_examples (
    id TEXT PRIMARY KEY,
    http_request_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    method TEXT NOT NULL DEFAULT 'GET',
    url TEXT NOT NULL DEFAULT '',
    request_headers TEXT NOT NULL DEFAULT '{}',
    request_body TEXT NOT NULL DEFAULT '',
    status_code INTEGER NOT NULL DEFAULT 200,
    status_text TEXT NOT NULL DEFAULT 'OK',
    response_headers TEXT NOT NULL DEFAULT '{}',
    response_body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (http_request_id) REFERENCES http_requests(id) ON DELETE CASCADE,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_envs_project ON environments(project_id);
  CREATE INDEX IF NOT EXISTS idx_http_reqs_project ON http_requests(project_id, created_at ASC);
  CREATE INDEX IF NOT EXISTS idx_http_examples_req ON http_examples(http_request_id, created_at ASC);
`);

// Safe migration for existing SQLite databases created before Clerk auth / folders
const projectCols = db.prepare('PRAGMA table_info(projects)').all() as { name: string }[];
if (!projectCols.some((col) => col.name === 'owner_id')) {
  db.exec("ALTER TABLE projects ADD COLUMN owner_id TEXT NOT NULL DEFAULT '';");
}
if (!projectCols.some((col) => col.name === 'passthrough_url')) {
  db.exec("ALTER TABLE projects ADD COLUMN passthrough_url TEXT NOT NULL DEFAULT '';");
}
db.exec('CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);');

const endpointCols = db.prepare('PRAGMA table_info(endpoints)').all() as { name: string }[];
if (!endpointCols.some((col) => col.name === 'folder')) {
  db.exec("ALTER TABLE endpoints ADD COLUMN folder TEXT NOT NULL DEFAULT '';");
}
if (!endpointCols.some((col) => col.name === 'position')) {
  db.exec('ALTER TABLE endpoints ADD COLUMN position INTEGER NOT NULL DEFAULT 0;');
}
if (!endpointCols.some((col) => col.name === 'passthrough')) {
  db.exec('ALTER TABLE endpoints ADD COLUMN passthrough INTEGER NOT NULL DEFAULT 0;');
}

const httpReqCols = db.prepare('PRAGMA table_info(http_requests)').all() as { name: string }[];
if (!httpReqCols.some((col) => col.name === 'position')) {
  db.exec('ALTER TABLE http_requests ADD COLUMN position INTEGER NOT NULL DEFAULT 0;');
}

const logCols = db.prepare('PRAGMA table_info(request_logs)').all() as { name: string }[];
if (!logCols.some((col) => col.name === 'source')) {
  db.exec("ALTER TABLE request_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'mock';");
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapProject(row: Record<string, unknown>): Project {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: String(row.description ?? ''),
    passthroughUrl: String(row.passthrough_url ?? ''),
    createdAt: String(row.created_at),
  };
}

export function mapEndpoint(row: Record<string, unknown>): Endpoint {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    folder: String(row.folder ?? ''),
    position: Number(row.position ?? 0),
    method: String(row.method) as HttpMethod,
    path: String(row.path),
    name: String(row.name ?? ''),
    enabled: Boolean(row.enabled),
    passthrough: Boolean(row.passthrough),
    createdAt: String(row.created_at),
  };
}

export function mapRule(row: Record<string, unknown>): ResponseRule {
  return {
    id: String(row.id),
    endpointId: String(row.endpoint_id),
    name: String(row.name),
    priority: Number(row.priority),
    isDefault: Boolean(row.is_default),
    matchMode: (row.match_mode === 'any' ? 'any' : 'all'),
    matchHeaders: safeJsonParse<HeaderCondition[]>(String(row.match_headers), []),
    matchQuery: safeJsonParse<QueryCondition[]>(String(row.match_query), []),
    matchBody: safeJsonParse<BodyCondition[]>(String(row.match_body), []),
    statusCode: Number(row.status_code),
    responseHeaders: safeJsonParse<Record<string, string>>(String(row.response_headers), {}),
    responseBody: String(row.response_body ?? ''),
    delayEnabled: Boolean(row.delay_enabled),
    delayMs: Number(row.delay_ms ?? 0),
    createdAt: String(row.created_at),
  };
}

export function mapLog(row: Record<string, unknown>): RequestLog {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    source: String(row.source ?? 'mock') as 'mock' | 'http_client',
    endpointId: row.endpoint_id ? String(row.endpoint_id) : null,
    ruleId: row.rule_id ? String(row.rule_id) : null,
    ruleName: row.rule_name ? String(row.rule_name) : null,
    method: String(row.method),
    path: String(row.path),
    fullUrl: String(row.full_url),
    requestHeaders: safeJsonParse<Record<string, string>>(String(row.request_headers), {}),
    requestQuery: safeJsonParse<Record<string, string>>(String(row.request_query), {}),
    requestBody: String(row.request_body ?? ''),
    responseStatus: Number(row.response_status),
    responseHeaders: safeJsonParse<Record<string, string>>(String(row.response_headers), {}),
    responseBody: String(row.response_body ?? ''),
    delayMs: Number(row.delay_ms ?? 0),
    durationMs: Number(row.duration_ms ?? 0),
    matched: Boolean(row.matched),
    createdAt: String(row.created_at),
  };
}

export function mapEnvironment(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    name: String(row.name),
    variables: safeJsonParse<{ key: string; value: string; enabled: boolean }[]>(
      String(row.variables ?? '[]'),
      []
    ),
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
  };
}

export function mapHttpRequest(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    folder: String(row.folder ?? ''),
    position: Number(row.position ?? 0),
    name: String(row.name),
    method: String(row.method ?? 'GET'),
    url: String(row.url ?? ''),
    params: safeJsonParse<{ key: string; value: string; enabled: boolean }[]>(
      String(row.params ?? '[]'),
      []
    ),
    headers: safeJsonParse<{ key: string; value: string; enabled: boolean }[]>(
      String(row.headers ?? '[]'),
      []
    ),
    auth: safeJsonParse<{ type: string; token?: string; username?: string; password?: string }>(
      String(row.auth ?? '{}'),
      { type: 'none' }
    ),
    bodyType: String(row.body_type ?? 'none'),
    body: String(row.body ?? ''),
    preRequestScript: String(row.pre_request_script ?? ''),
    testScript: String(row.test_script ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function seedDemoProjectForUser(ownerId: string): void {
  const countRow = db
    .prepare('SELECT COUNT(*) as count FROM projects WHERE owner_id = ?')
    .get(ownerId) as { count: number };
  if (countRow.count > 0) return;

  const now = new Date().toISOString();
  const projectId = randomUUID();
  const baseSlug = 'demo-shop';
  const slugConflict = db.prepare('SELECT id FROM projects WHERE slug = ?').get(baseSlug);
  const slug = slugConflict ? `demo-shop-${projectId.slice(0, 5)}` : baseSlug;

  db.prepare(
    'INSERT INTO projects (id, owner_id, name, slug, description, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    projectId,
    ownerId,
    'Demo E-Commerce API',
    slug,
    'Sample multi-response mock API with header, query, and body matching.',
    now
  );

  // Endpoint 1: POST /orders
  db.prepare(
    'INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
  ).run(randomUUID(), projectId, 'Orders', now);
  db.prepare(
    'INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)'
  ).run(randomUUID(), projectId, 'Users', now);

  const ordersEndpointId = randomUUID();
  db.prepare(
    'INSERT INTO endpoints (id, project_id, folder, method, path, name, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(ordersEndpointId, projectId, 'Orders', 'POST', '/orders', 'Create Order', 1, now);

  db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    ordersEndpointId,
    'VIP Express Order (Header X-Tier: vip)',
    1,
    0,
    'all',
    JSON.stringify([{ key: 'X-Tier', operator: 'equals', value: 'vip' }]),
    JSON.stringify([]),
    JSON.stringify([]),
    201,
    JSON.stringify({ 'Content-Type': 'application/json', 'X-Mock-Rule': 'vip-order' }),
    JSON.stringify(
      {
        status: 'created',
        tier: 'vip',
        priorityShipping: true,
        orderId: 'ORD-VIP-9001',
      },
      null,
      2
    ),
    0,
    0,
    now
  );

  db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    ordersEndpointId,
    'Out of Stock (Body item == "SOLD_OUT")',
    2,
    0,
    'all',
    JSON.stringify([]),
    JSON.stringify([]),
    JSON.stringify([{ path: 'item', operator: 'equals', value: 'SOLD_OUT' }]),
    409,
    JSON.stringify({ 'Content-Type': 'application/json', 'X-Mock-Rule': 'out-of-stock' }),
    JSON.stringify(
      {
        error: 'OUT_OF_STOCK',
        message: 'The requested item is currently unavailable.',
      },
      null,
      2
    ),
    0,
    0,
    now
  );

  db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    ordersEndpointId,
    'Default Success Response',
    3,
    1,
    'all',
    JSON.stringify([]),
    JSON.stringify([]),
    JSON.stringify([]),
    200,
    JSON.stringify({ 'Content-Type': 'application/json', 'X-Mock-Rule': 'default' }),
    JSON.stringify(
      {
        status: 'created',
        tier: 'standard',
        orderId: 'ORD-1001',
      },
      null,
      2
    ),
    0,
    0,
    now
  );

  // Endpoint 2: GET /users/:id
  const usersEndpointId = randomUUID();
  db.prepare(
    'INSERT INTO endpoints (id, project_id, folder, method, path, name, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(usersEndpointId, projectId, 'Users', 'GET', '/users/:id', 'Get User Profile', 1, now);

  db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    usersEndpointId,
    'Admin View (Query include=secrets)',
    1,
    0,
    'all',
    JSON.stringify([]),
    JSON.stringify([{ key: 'include', operator: 'equals', value: 'secrets' }]),
    JSON.stringify([]),
    200,
    JSON.stringify({ 'Content-Type': 'application/json' }),
    JSON.stringify(
      {
        id: 'usr_123',
        name: 'Alya Pratama',
        role: 'admin',
        apiKeyPreview: 'sk_live_****8821',
      },
      null,
      2
    ),
    0,
    0,
    now
  );

  db.prepare(
    `INSERT INTO response_rules
      (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    usersEndpointId,
    'Default User Response',
    2,
    1,
    'all',
    JSON.stringify([]),
    JSON.stringify([]),
    JSON.stringify([]),
    200,
    JSON.stringify({ 'Content-Type': 'application/json' }),
    JSON.stringify(
      {
        id: 'usr_123',
        name: 'Alya Pratama',
        role: 'member',
      },
      null,
      2
    ),
    0,
    0,
    now
  );
}
