import type { HttpAuthConfig, HttpBodyType, HttpMethod, KeyValueItem } from '../types';

export interface ParsedCurlRequest {
  method: string;
  url: string;
  baseUrl: string;
  path: string;
  params: KeyValueItem[];
  headers: KeyValueItem[];
  auth: HttpAuthConfig;
  bodyType: HttpBodyType;
  body: string;
  name: string;
}

const VALID_MOCK_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY']);

/**
 * Tokenize a shell command supporting line continuations, single quotes,
 * double quotes (with backslash escapes), and $'...' ANSI-C quotes.
 */
function tokenizeShell(input: string): string[] {
  const normalized = input
    .replace(/\r\n/g, '\n')
    .replace(/\\\n\s*/g, ' ')
    .trim();

  const tokens: string[] = [];
  let current = '';
  let inToken = false;
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];

    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
      i++;
      continue;
    }

    inToken = true;

    // $'...' ANSI-C string
    if (ch === '$' && normalized[i + 1] === "'") {
      i += 2;
      while (i < normalized.length && normalized[i] !== "'") {
        if (normalized[i] === '\\' && i + 1 < normalized.length) {
          const next = normalized[i + 1];
          if (next === 'n') current += '\n';
          else if (next === 't') current += '\t';
          else if (next === 'r') current += '\r';
          else current += next;
          i += 2;
        } else {
          current += normalized[i];
          i++;
        }
      }
      i++; // skip closing '
      continue;
    }

    if (ch === "'") {
      i++;
      while (i < normalized.length && normalized[i] !== "'") {
        current += normalized[i];
        i++;
      }
      i++; // skip closing '
      continue;
    }

    if (ch === '"') {
      i++;
      while (i < normalized.length && normalized[i] !== '"') {
        if (normalized[i] === '\\' && i + 1 < normalized.length) {
          const next = normalized[i + 1];
          if (next === '"' || next === '\\' || next === '$' || next === '`') {
            current += next;
            i += 2;
            continue;
          }
        }
        current += normalized[i];
        i++;
      }
      i++; // skip closing "
      continue;
    }

    if (ch === '\\' && i + 1 < normalized.length) {
      current += normalized[i + 1];
      i += 2;
      continue;
    }

    current += ch;
    i++;
  }

  if (inToken) {
    tokens.push(current);
  }

  return tokens;
}

export function isCurlCommand(text: string): boolean {
  const cleaned = text.trim().replace(/^\$\s+/, '');
  return /^curl(?:\s|$)/i.test(cleaned);
}

export function parseCurlCommand(rawInput: string): ParsedCurlRequest {
  const cleaned = rawInput.trim().replace(/^\$\s+/, '');
  const tokens = tokenizeShell(cleaned);

  if (tokens.length === 0 || tokens[0].toLowerCase() !== 'curl') {
    throw new Error('Input must start with a valid "curl" command.');
  }

  let explicitMethod = '';
  let forceGet = false;
  let rawUrl = '';
  const headers: KeyValueItem[] = [];
  let auth: HttpAuthConfig = { type: 'none' };
  const dataParts: string[] = [];
  let hasUrlEncodedFlag = false;

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];

    const readValue = (flag: string): string | null => {
      if (tok === flag) {
        return i + 1 < tokens.length ? tokens[++i] : '';
      }
      if (tok.startsWith(`${flag}=`)) {
        return tok.slice(flag.length + 1);
      }
      return null;
    };

    const reqVal = readValue('-X') ?? readValue('--request');
    if (reqVal !== null) {
      explicitMethod = reqVal.trim().toUpperCase();
      continue;
    }

    if (tok === '-G' || tok === '--get') {
      forceGet = true;
      continue;
    }

    const urlVal = readValue('--url');
    if (urlVal !== null) {
      rawUrl = urlVal.trim();
      continue;
    }

    const headerVal = readValue('-H') ?? readValue('--header');
    if (headerVal !== null) {
      const colonIdx = headerVal.indexOf(':');
      if (colonIdx > 0) {
        const key = headerVal.slice(0, colonIdx).trim();
        const value = headerVal.slice(colonIdx + 1).trim();
        if (key.toLowerCase() === 'authorization' && /^Bearer\s+/i.test(value)) {
          auth = { type: 'bearer', token: value.replace(/^Bearer\s+/i, '').trim() };
        } else {
          headers.push({ key, value, enabled: true });
        }
      }
      continue;
    }

    const userVal = readValue('-u') ?? readValue('--user');
    if (userVal !== null) {
      const sep = userVal.indexOf(':');
      auth = {
        type: 'basic',
        username: sep >= 0 ? userVal.slice(0, sep) : userVal,
        password: sep >= 0 ? userVal.slice(sep + 1) : '',
      };
      continue;
    }

    const uaVal = readValue('-A') ?? readValue('--user-agent');
    if (uaVal !== null) {
      headers.push({ key: 'User-Agent', value: uaVal, enabled: true });
      continue;
    }

    const cookieVal = readValue('-b') ?? readValue('--cookie');
    if (cookieVal !== null) {
      headers.push({ key: 'Cookie', value: cookieVal, enabled: true });
      continue;
    }

    const dataVal =
      readValue('-d') ??
      readValue('--data') ??
      readValue('--data-raw') ??
      readValue('--data-binary');
    if (dataVal !== null) {
      dataParts.push(dataVal);
      continue;
    }

    const urlEncVal = readValue('--data-urlencode');
    if (urlEncVal !== null) {
      hasUrlEncodedFlag = true;
      dataParts.push(urlEncVal);
      continue;
    }

    // Ignore common flags without args
    if (
      tok === '-L' ||
      tok === '--location' ||
      tok === '-k' ||
      tok === '--insecure' ||
      tok === '-i' ||
      tok === '--include' ||
      tok === '-s' ||
      tok === '--silent' ||
      tok === '-v' ||
      tok === '--verbose' ||
      tok === '--compressed'
    ) {
      continue;
    }

    // Ignore unknown flags with separate value only if not a URL
    if (tok.startsWith('-')) {
      continue;
    }

    if (!rawUrl) {
      rawUrl = tok.trim();
    }
  }

  if (!rawUrl) {
    throw new Error('No URL found in cURL command.');
  }

  if (!/^https?:\/\//i.test(rawUrl) && !rawUrl.startsWith('{{')) {
    rawUrl = `http://${rawUrl}`;
  }

  let baseUrl = rawUrl;
  let path = '/';
  const params: KeyValueItem[] = [];

  try {
    const qIdx = rawUrl.indexOf('?');
    if (qIdx >= 0) {
      baseUrl = rawUrl.slice(0, qIdx);
      const queryPart = rawUrl.slice(qIdx + 1).split('#')[0];
      for (const pair of queryPart.split('&')) {
        if (!pair) continue;
        const eqIdx = pair.indexOf('=');
        const k = eqIdx >= 0 ? decodeURIComponent(pair.slice(0, eqIdx)) : decodeURIComponent(pair);
        const v = eqIdx >= 0 ? decodeURIComponent(pair.slice(eqIdx + 1)) : '';
        params.push({ key: k, value: v, enabled: true });
      }
    }

    if (/^https?:\/\//i.test(baseUrl)) {
      path = new URL(baseUrl).pathname || '/';
    } else {
      const stripped = baseUrl.replace(/^\{\{[^}]+\}\}/, '');
      path = stripped.startsWith('/') ? stripped : `/${stripped}`;
    }
  } catch {
    path = '/';
  }

  const body = dataParts.join('&');
  const method = forceGet
    ? 'GET'
    : explicitMethod || (dataParts.length > 0 ? 'POST' : 'GET');

  const contentTypeHeader = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value ?? '';
  let bodyType: HttpBodyType = 'none';
  if (body.length > 0) {
    if (hasUrlEncodedFlag || contentTypeHeader.toLowerCase().includes('x-www-form-urlencoded')) {
      bodyType = 'urlencoded';
    } else if (contentTypeHeader.toLowerCase().includes('json')) {
      bodyType = 'json';
    } else {
      try {
        JSON.parse(body);
        bodyType = 'json';
      } catch {
        bodyType = 'raw';
      }
    }
  }

  return {
    method,
    url: rawUrl,
    baseUrl,
    path,
    params,
    headers,
    auth,
    bodyType,
    body,
    name: `${method} ${path}`,
  };
}

export function parseMultipleCurlCommands(rawInput: string): ParsedCurlRequest[] {
  const lines = rawInput.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim().replace(/^\$\s+/, '');
    if (/^curl(?:\s|$)/i.test(trimmed) && current.length > 0) {
      blocks.push(current.join('\n'));
      current = [line];
    } else if (trimmed || current.length > 0) {
      current.push(line);
    }
  }
  if (current.length > 0) {
    blocks.push(current.join('\n'));
  }

  const results: ParsedCurlRequest[] = [];
  for (const block of blocks) {
    if (!block.trim()) continue;
    results.push(parseCurlCommand(block));
  }
  if (results.length === 0) {
    throw new Error('No valid cURL command found.');
  }
  return results;
}

export function toMockMethod(method: string): HttpMethod {
  const upper = method.toUpperCase() as HttpMethod;
  return VALID_MOCK_METHODS.has(upper) ? upper : 'ANY';
}

function shellEscapeSingle(val: string): string {
  return `'${val.replace(/'/g, `'\\''`)}'`;
}

export function buildCurlCommand(opts: {
  method: string;
  url: string;
  params?: KeyValueItem[];
  headers?: KeyValueItem[];
  auth?: HttpAuthConfig;
  bodyType?: HttpBodyType;
  body?: string;
}): string {
  const method = (opts.method || 'GET').toUpperCase();
  let finalUrl = (opts.url || '').trim();
  const activeParams = (opts.params ?? []).filter((p) => p.enabled && p.key.trim());
  if (activeParams.length > 0 && finalUrl) {
    const qs = activeParams
      .map((p) => `${encodeURIComponent(p.key.trim())}=${encodeURIComponent(p.value)}`)
      .join('&');
    finalUrl += (finalUrl.includes('?') ? '&' : '?') + qs;
  }

  const headerLines: string[] = [];
  let hasAuthHeader = false;
  for (const h of opts.headers ?? []) {
    if (!h.enabled || !h.key.trim()) continue;
    if (h.key.trim().toLowerCase() === 'authorization') hasAuthHeader = true;
    headerLines.push(`--header ${shellEscapeSingle(`${h.key.trim()}: ${h.value}`)}`);
  }

  if (!hasAuthHeader && opts.auth) {
    if (opts.auth.type === 'bearer' && opts.auth.token) {
      headerLines.push(`--header ${shellEscapeSingle(`Authorization: Bearer ${opts.auth.token}`)}`);
    } else if (opts.auth.type === 'basic') {
      const encoded = btoa(`${opts.auth.username ?? ''}:${opts.auth.password ?? ''}`);
      headerLines.push(`--header ${shellEscapeSingle(`Authorization: Basic ${encoded}`)}`);
    }
  }

  const lines: string[] = [`curl --location --request ${method} ${shellEscapeSingle(finalUrl || 'http://localhost')}`];
  lines.push(...headerLines);

  if (opts.bodyType && opts.bodyType !== 'none' && opts.body) {
    lines.push(`--data-raw ${shellEscapeSingle(opts.body)}`);
  }

  return lines.join(' \\\n  ');
}
