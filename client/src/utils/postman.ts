import type {
  Endpoint,
  HttpAuthConfig,
  HttpBodyType,
  HttpMethod,
  KeyValueItem,
  Project,
  ResponseRule,
  SavedHttpRequest,
} from '../types';

export interface ParsedPostmanRule {
  name: string;
  statusCode: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  isDefault: boolean;
}

export interface ParsedPostmanHttpRequest {
  folder: string;
  name: string;
  method: string;
  url: string;
  params: KeyValueItem[];
  headers: KeyValueItem[];
  auth: HttpAuthConfig;
  bodyType: HttpBodyType;
  body: string;
  preRequestScript: string;
  testScript: string;
}

export interface ParsedPostmanEndpoint {
  id: string;
  folder: string;
  method: HttpMethod;
  path: string;
  name: string;
  rules: ParsedPostmanRule[];
  httpRequest?: ParsedPostmanHttpRequest;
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
        event?: unknown;
        request?: {
          method?: unknown;
          url?: unknown;
          header?: unknown;
          auth?: unknown;
          body?: unknown;
        };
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
        const rawMethodStr = String(item.request.method ?? 'GET').toUpperCase();
        const rawMethod = rawMethodStr as HttpMethod;
        const method = VALID_METHODS.has(rawMethod) ? rawMethod : 'ANY';
        const path = extractPathFromUrl(item.request.url);
        const name =
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : `${method} ${path}`;
        const rules = parseSavedResponses(item.response);
        exampleCount += rules.length;

        // Extract full HTTP Client request details
        const rawUrl =
          typeof item.request.url === 'string'
            ? item.request.url
            : item.request.url &&
                typeof item.request.url === 'object' &&
                typeof (item.request.url as { raw?: unknown }).raw === 'string'
              ? String((item.request.url as { raw: string }).raw)
              : path;
        const cleanUrl = rawUrl.split('?')[0];
        const params: KeyValueItem[] = [];
        if (
          item.request.url &&
          typeof item.request.url === 'object' &&
          Array.isArray((item.request.url as { query?: unknown }).query)
        ) {
          for (const q of (item.request.url as { query: unknown[] }).query) {
            const qObj = q as { key?: unknown; value?: unknown; disabled?: unknown };
            if (qObj && typeof qObj.key === 'string' && qObj.key.trim()) {
              params.push({
                key: qObj.key.trim(),
                value: String(qObj.value ?? ''),
                enabled: qObj.disabled !== true,
              });
            }
          }
        }

        const headers: KeyValueItem[] = [];
        if (Array.isArray(item.request.header)) {
          for (const h of item.request.header) {
            const hObj = h as { key?: unknown; value?: unknown; disabled?: unknown };
            if (hObj && typeof hObj.key === 'string' && hObj.key.trim()) {
              headers.push({
                key: hObj.key.trim(),
                value: String(hObj.value ?? ''),
                enabled: hObj.disabled !== true,
              });
            }
          }
        }

        let auth: HttpAuthConfig = { type: 'none' };
        if (item.request.auth && typeof item.request.auth === 'object') {
          const aObj = item.request.auth as {
            type?: unknown;
            bearer?: { key?: string; value?: string }[];
            basic?: { key?: string; value?: string }[];
          };
          if (aObj.type === 'bearer' && Array.isArray(aObj.bearer)) {
            const token = aObj.bearer.find((b) => b.key === 'token')?.value ?? '';
            auth = { type: 'bearer', token };
          } else if (aObj.type === 'basic' && Array.isArray(aObj.basic)) {
            const username = aObj.basic.find((b) => b.key === 'username')?.value ?? '';
            const password = aObj.basic.find((b) => b.key === 'password')?.value ?? '';
            auth = { type: 'basic', username, password };
          }
        }

        let bodyType: HttpBodyType = 'none';
        let body = '';
        if (item.request.body && typeof item.request.body === 'object') {
          const bObj = item.request.body as {
            mode?: unknown;
            raw?: unknown;
            options?: { raw?: { language?: unknown } };
            urlencoded?: { key?: string; value?: string; disabled?: boolean }[];
          };
          if (bObj.mode === 'raw' && typeof bObj.raw === 'string') {
            body = bObj.raw;
            bodyType = bObj.options?.raw?.language === 'json' ? 'json' : 'raw';
          } else if (bObj.mode === 'urlencoded' && Array.isArray(bObj.urlencoded)) {
            bodyType = 'urlencoded';
            body = bObj.urlencoded
              .filter((u) => !u.disabled && u.key)
              .map((u) => `${encodeURIComponent(u.key ?? '')}=${encodeURIComponent(u.value ?? '')}`)
              .join('&');
          }
        }

        let preRequestScript = '';
        let testScript = '';
        if (Array.isArray(item.event)) {
          for (const ev of item.event) {
            const evObj = ev as { listen?: unknown; script?: { exec?: unknown } };
            const execLines = Array.isArray(evObj?.script?.exec)
              ? evObj.script.exec.map((l) => String(l ?? '')).join('\n')
              : '';
            if (evObj.listen === 'prerequest') preRequestScript = execLines;
            if (evObj.listen === 'test') testScript = execLines;
          }
        }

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
          httpRequest: {
            folder: currentFolder,
            name,
            method: rawMethodStr,
            url: cleanUrl,
            params,
            headers,
            auth,
            bodyType,
            body,
            preRequestScript,
            testScript,
          },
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

const POSTMAN_SCHEMA_V21 =
  'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

function buildPostmanUrl(rawUrl: string, extraParams: KeyValueItem[] = []) {
  const enabledParams = extraParams.filter((p) => p.key.trim().length > 0);
  const queryString = enabledParams
    .filter((p) => p.enabled)
    .map((p) => `${encodeURIComponent(p.key.trim())}=${encodeURIComponent(p.value)}`)
    .join('&');

  const fullRaw =
    queryString && rawUrl
      ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}${queryString}`
      : rawUrl;

  const query = enabledParams.map((p) => ({
    key: p.key.trim(),
    value: p.value,
    disabled: !p.enabled,
  }));

  // Parse protocol, host, port, path cleanly even when {{vars}} are present
  const withoutQuery = (rawUrl || '').split('#')[0].split('?')[0].trim();
  const protoMatch = /^(https?):\/\/([^/]+)(.*)$/i.exec(withoutQuery);
  if (protoMatch) {
    const protocol = protoMatch[1].toLowerCase();
    const hostPort = protoMatch[2];
    const restPath = protoMatch[3] || '/';
    const [hostOnly, port] = hostPort.split(':');
    return {
      raw: fullRaw,
      protocol,
      host: hostOnly.split('.'),
      ...(port ? { port } : {}),
      path: restPath.split('/').filter(Boolean),
      ...(query.length > 0 ? { query } : {}),
    };
  }

  // Handle {{baseUrl}}/path
  const varMatch = /^(\{\{[^}]+\}\})(.*)$/.exec(withoutQuery);
  if (varMatch) {
    return {
      raw: fullRaw,
      host: [varMatch[1]],
      path: (varMatch[2] || '/').split('/').filter(Boolean),
      ...(query.length > 0 ? { query } : {}),
    };
  }

  return {
    raw: fullRaw,
    path: withoutQuery.split('/').filter(Boolean),
    ...(query.length > 0 ? { query } : {}),
  };
}

function groupItemsByFolder<T extends { folder: string }>(
  items: T[],
  mapItem: (item: T) => Record<string, unknown>
): Record<string, unknown>[] {
  const folderMap = new Map<string, Record<string, unknown>[]>();
  const rootItems: Record<string, unknown>[] = [];

  for (const item of items) {
    const mapped = mapItem(item);
    const folder = item.folder.trim();
    if (!folder) {
      rootItems.push(mapped);
    } else {
      const list = folderMap.get(folder) ?? [];
      list.push(mapped);
      folderMap.set(folder, list);
    }
  }

  const folderEntries = Array.from(folderMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, children]) => ({
      name,
      item: children,
    }));

  return [...folderEntries, ...rootItems];
}

export function exportMockEndpointsToPostman(params: {
  project: Project;
  baseUrl: string;
  endpoints: Endpoint[];
  rulesByEndpoint: Record<string, ResponseRule[]>;
}) {
  const base = params.baseUrl.replace(/\/+$/, '');
  const items = groupItemsByFolder(params.endpoints, (ep) => {
    const method = ep.method === 'ANY' ? 'GET' : ep.method;
    const urlObj = buildPostmanUrl(`${base}${ep.path}`);
    const rules = params.rulesByEndpoint[ep.id] ?? [];

    const request = {
      method,
      header: [],
      url: urlObj,
    };

    const response = rules.map((rule) => ({
      name: rule.name,
      originalRequest: request,
      status: String(rule.statusCode),
      code: rule.statusCode,
      _postman_previewlanguage: 'json',
      header: Object.entries(rule.responseHeaders).map(([key, value]) => ({
        key,
        value,
      })),
      body: rule.responseBody,
    }));

    return {
      name: ep.name || `${ep.method} ${ep.path}`,
      request,
      response,
    };
  });

  return {
    info: {
      _postman_id: params.project.id,
      name: `${params.project.name} (MockShare)`,
      description: params.project.description || 'Exported from MockShare',
      schema: POSTMAN_SCHEMA_V21,
    },
    item: items,
  };
}

export function exportHttpRequestsToPostman(params: {
  projectName: string;
  projectId: string;
  requests: SavedHttpRequest[];
}) {
  const items = groupItemsByFolder(params.requests, (req) => {
    const header = req.headers
      .filter((h) => h.key.trim().length > 0)
      .map((h) => ({
        key: h.key.trim(),
        value: h.value,
        disabled: !h.enabled,
      }));

    let auth: Record<string, unknown> | undefined;
    if (req.auth?.type === 'bearer') {
      auth = {
        type: 'bearer',
        bearer: [{ key: 'token', value: req.auth.token ?? '', type: 'string' }],
      };
    } else if (req.auth?.type === 'basic') {
      auth = {
        type: 'basic',
        basic: [
          { key: 'username', value: req.auth.username ?? '', type: 'string' },
          { key: 'password', value: req.auth.password ?? '', type: 'string' },
        ],
      };
    }

    let body: Record<string, unknown> | undefined;
    if (req.bodyType === 'json' || req.bodyType === 'raw') {
      body = {
        mode: 'raw',
        raw: req.body,
        ...(req.bodyType === 'json'
          ? { options: { raw: { language: 'json' } } }
          : {}),
      };
    } else if (req.bodyType === 'urlencoded') {
      const urlencoded = req.body
        .split('&')
        .filter(Boolean)
        .map((pair) => {
          const [k, v = ''] = pair.split('=');
          return { key: decodeURIComponent(k), value: decodeURIComponent(v), type: 'text' };
        });
      body = { mode: 'urlencoded', urlencoded };
    }

    const event: Record<string, unknown>[] = [];
    if (req.preRequestScript?.trim()) {
      event.push({
        listen: 'prerequest',
        script: {
          type: 'text/javascript',
          exec: req.preRequestScript.split('\n'),
        },
      });
    }
    if (req.testScript?.trim()) {
      event.push({
        listen: 'test',
        script: {
          type: 'text/javascript',
          exec: req.testScript.split('\n'),
        },
      });
    }

    return {
      name: req.name,
      ...(event.length > 0 ? { event } : {}),
      request: {
        method: req.method,
        ...(auth ? { auth } : {}),
        header,
        ...(body ? { body } : {}),
        url: buildPostmanUrl(req.url, req.params),
      },
      response: [],
    };
  });

  return {
    info: {
      _postman_id: params.projectId,
      name: `${params.projectName} (HTTP Client)`,
      description: 'Exported from MockShare HTTP Client',
      schema: POSTMAN_SCHEMA_V21,
    },
    item: items,
  };
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
