import type { HttpMethod } from '../types';

export interface ParsedPostmanRule {
  name: string;
  statusCode: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  isDefault: boolean;
}

export interface ParsedPostmanEndpoint {
  id: string;
  folder: string;
  method: HttpMethod;
  path: string;
  name: string;
  rules: ParsedPostmanRule[];
}

export interface ParsedPostmanCollection {
  collectionName: string;
  description: string;
  folders: string[];
  endpoints: ParsedPostmanEndpoint[];
  exampleCount: number;
}

const VALID_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY']);

function normalizeSegment(seg: string): string {
  const trimmed = seg.trim();
  if (/^\{\{[^}]+\}\}$/.test(trimmed)) {
    const varName = trimmed.slice(2, -2).trim().replace(/[^a-zA-Z0-9_]/g, '_');
    return varName ? `:${varName}` : ':param';
  }
  return trimmed;
}

function extractPathFromUrl(url: unknown): string {
  if (typeof url === 'string') {
    let raw = url.trim();
    if (!raw) return '/';

    // Strip query string and hash
    raw = raw.split('#')[0].split('?')[0];

    // Strip protocol + host (e.g. https://api.example.com/v1/users)
    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        raw = parsed.pathname;
      } catch {
        raw = raw.replace(/^https?:\/\/[^/]*/i, '');
      }
    } else if (/^\{\{[^}]+\}\}/.test(raw)) {
      // Strip leading Postman variable like {{baseUrl}}/v1/users
      raw = raw.replace(/^\{\{[^}]+\}\}/, '');
    } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(:\d+)?(\/|$)/.test(raw)) {
      // Strip bare host like api.example.com:8080/v1/users
      raw = raw.replace(/^[^/]+/, '');
    }

    const segments = raw
      .split('/')
      .filter(Boolean)
      .map(normalizeSegment);
    return segments.length > 0 ? `/${segments.join('/')}` : '/';
  }

  if (url && typeof url === 'object') {
    const obj = url as { raw?: unknown; path?: unknown };
    if (Array.isArray(obj.path) && obj.path.length > 0) {
      const segments = obj.path
        .map((s) => String(s ?? '').trim())
        .filter(Boolean)
        .map(normalizeSegment);
      if (segments.length > 0) {
        return `/${segments.join('/')}`;
      }
    }
    if (typeof obj.raw === 'string') {
      return extractPathFromUrl(obj.raw);
    }
  }

  return '/';
}

function parseSavedResponses(rawResponses: unknown): ParsedPostmanRule[] {
  if (!Array.isArray(rawResponses) || rawResponses.length === 0) {
    return [];
  }

  const rules: ParsedPostmanRule[] = [];
  for (let i = 0; i < rawResponses.length; i++) {
    const resp = rawResponses[i] as {
      name?: unknown;
      code?: unknown;
      header?: unknown;
      body?: unknown;
    };
    if (!resp || typeof resp !== 'object') continue;

    const codeNum = Number(resp.code);
    const statusCode =
      Number.isInteger(codeNum) && codeNum >= 100 && codeNum <= 599 ? codeNum : 200;

    const responseHeaders: Record<string, string> = {};
    if (Array.isArray(resp.header)) {
      for (const h of resp.header) {
        const item = h as { key?: unknown; value?: unknown; disabled?: unknown };
        if (item && item.disabled !== true && typeof item.key === 'string' && item.key.trim()) {
          responseHeaders[item.key.trim()] = String(item.value ?? '');
        }
      }
    }
    if (Object.keys(responseHeaders).length === 0) {
      responseHeaders['Content-Type'] = 'application/json';
    }

    const responseBody = typeof resp.body === 'string' ? resp.body : '';
    const name =
      typeof resp.name === 'string' && resp.name.trim()
        ? resp.name.trim()
        : `Example (${statusCode})`;

    rules.push({
      name,
      statusCode,
      responseHeaders,
      responseBody,
      isDefault: false,
    });
  }

  if (rules.length > 0) {
    const defaultIdx = rules.findIndex((r) => r.statusCode >= 200 && r.statusCode < 300);
    rules[defaultIdx >= 0 ? defaultIdx : 0].isDefault = true;
  }

  return rules;
}

export function parsePostmanCollection(rawJson: string): ParsedPostmanCollection {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Please export a Postman Collection v2.0/v2.1 JSON file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid Postman Collection format.');
  }

  const root = parsed as {
    info?: { name?: unknown; description?: unknown };
    item?: unknown;
  };

  if (!Array.isArray(root.item)) {
    throw new Error('Missing "item" array. Please export as Postman Collection v2.0 or v2.1.');
  }

  const collectionName =
    typeof root.info?.name === 'string' && root.info.name.trim()
      ? root.info.name.trim()
      : 'Imported Postman Collection';

  const description =
    typeof root.info?.description === 'string'
      ? root.info.description.trim()
      : typeof root.info?.description === 'object' &&
          root.info?.description !== null &&
          typeof (root.info.description as { content?: unknown }).content === 'string'
        ? String((root.info.description as { content: string }).content).trim()
        : '';

  const endpoints: ParsedPostmanEndpoint[] = [];
  const folderSet = new Set<string>();
  let exampleCount = 0;

  function walk(items: unknown[], currentFolder: string) {
    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as {
        name?: unknown;
        item?: unknown;
        request?: { method?: unknown; url?: unknown };
        response?: unknown;
      };

      if (Array.isArray(item.item)) {
        const folderName =
          typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'Folder';
        const nextFolder = currentFolder ? `${currentFolder} / ${folderName}` : folderName;
        walk(item.item, nextFolder);
        continue;
      }

      if (item.request && typeof item.request === 'object') {
        const rawMethod = String(item.request.method ?? 'GET').toUpperCase() as HttpMethod;
        const method = VALID_METHODS.has(rawMethod) ? rawMethod : 'ANY';
        const path = extractPathFromUrl(item.request.url);
        const name =
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : `${method} ${path}`;
        const rules = parseSavedResponses(item.response);
        exampleCount += rules.length;

        if (currentFolder) {
          folderSet.add(currentFolder);
        }

        endpoints.push({
          id: `${endpoints.length}-${method}-${path}`,
          folder: currentFolder,
          method,
          path,
          name,
          rules,
        });
      }
    }
  }

  walk(root.item, '');

  if (endpoints.length === 0) {
    throw new Error('No HTTP requests found inside this Postman Collection.');
  }

  return {
    collectionName,
    description,
    folders: Array.from(folderSet).sort((a, b) => a.localeCompare(b)),
    endpoints,
    exampleCount,
  };
}

export function slugifyProjectName(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'postman-import'
  );
}
