import type {
  BodyCondition,
  Endpoint,
  HeaderCondition,
  MatchOperator,
  QueryCondition,
  ResponseRule,
} from './types.js';

export function normalizePath(p: string): string {
  const trimmed = p.trim();
  if (!trimmed || trimmed === '/') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.length > 1 && withLeading.endsWith('/')
    ? withLeading.slice(0, -1)
    : withLeading;
}

/**
 * Matches a pattern like `/users/:id` or `/files/*` against an incoming path `/users/42`.
 * Returns a specificity score (>= 0) if matched, or -1 if not matched.
 */
export function matchEndpointPath(pattern: string, actualPath: string): number {
  const normPattern = normalizePath(pattern);
  const normActual = normalizePath(actualPath);

  if (normPattern === normActual) return 1000;

  const patternParts = normPattern.split('/').filter(Boolean);
  const actualParts = normActual.split('/').filter(Boolean);

  let score = 0;
  for (let i = 0; i < patternParts.length; i++) {
    const pSeg = patternParts[i];
    if (pSeg === '*') {
      // Wildcard matches the rest of the path
      return score + 1;
    }
    if (i >= actualParts.length) {
      return -1;
    }
    const aSeg = actualParts[i];
    if (pSeg.startsWith(':') && pSeg.length > 1) {
      score += 10;
    } else if (pSeg === aSeg) {
      score += 100;
    } else {
      return -1;
    }
  }

  return patternParts.length === actualParts.length ? score : -1;
}

export function findBestMatchingEndpoint(
  endpoints: Endpoint[],
  method: string,
  actualPath: string
): Endpoint | null {
  const upperMethod = method.toUpperCase();
  let best: { endpoint: Endpoint; score: number } | null = null;

  for (const ep of endpoints) {
    if (!ep.enabled) continue;
    if (ep.method !== 'ANY' && ep.method !== upperMethod) continue;

    const pathScore = matchEndpointPath(ep.path, actualPath);
    if (pathScore < 0) continue;

    const methodBonus = ep.method === upperMethod ? 500 : 0;
    const totalScore = pathScore + methodBonus;

    if (!best || totalScore > best.score) {
      best = { endpoint: ep, score: totalScore };
    }
  }

  return best ? best.endpoint : null;
}

function evaluateOperator(
  exists: boolean,
  actualValue: string,
  operator: MatchOperator,
  expectedValue: string
): boolean {
  switch (operator) {
    case 'exists':
      return exists;
    case 'equals':
      return exists && actualValue === expectedValue;
    case 'contains':
      return exists && actualValue.includes(expectedValue);
    case 'regex':
      if (!exists) return false;
      try {
        return new RegExp(expectedValue).test(actualValue);
      } catch {
        return false;
      }
    default:
      return false;
  }
}

function getByDotPath(obj: unknown, dotPath: string): { exists: boolean; value: string } {
  if (obj === null || obj === undefined) return { exists: false, value: '' };
  const parts = dotPath.split('.').filter(Boolean);
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return { exists: false, value: '' };
    }
    if (Array.isArray(current)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return { exists: false, value: '' };
      }
      current = current[idx];
    } else {
      const record = current as Record<string, unknown>;
      if (!(part in record)) {
        return { exists: false, value: '' };
      }
      current = record[part];
    }
  }

  if (current === undefined || current === null) {
    return { exists: current === null, value: current === null ? 'null' : '' };
  }
  if (typeof current === 'object') {
    return { exists: true, value: JSON.stringify(current) };
  }
  return { exists: true, value: String(current) };
}

export interface IncomingRequestContext {
  headers: Record<string, string>;
  query: Record<string, string>;
  rawBody: string;
}

function evaluateRuleConditions(rule: ResponseRule, ctx: IncomingRequestContext): boolean {
  const results: boolean[] = [];

  // Normalize headers to lowercase keys for case-insensitive lookup
  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(ctx.headers)) {
    lowerHeaders[k.toLowerCase()] = v;
  }

  for (const cond of rule.matchHeaders as HeaderCondition[]) {
    if (!cond.key.trim()) continue;
    const key = cond.key.trim().toLowerCase();
    const exists = key in lowerHeaders;
    const actual = exists ? lowerHeaders[key] : '';
    results.push(evaluateOperator(exists, actual, cond.operator, cond.value));
  }

  for (const cond of rule.matchQuery as QueryCondition[]) {
    if (!cond.key.trim()) continue;
    const key = cond.key.trim();
    const exists = key in ctx.query;
    const actual = exists ? ctx.query[key] : '';
    results.push(evaluateOperator(exists, actual, cond.operator, cond.value));
  }

  let parsedBody: unknown = undefined;
  let bodyParsed = false;
  const ensureParsedBody = () => {
    if (bodyParsed) return parsedBody;
    bodyParsed = true;
    try {
      parsedBody = ctx.rawBody ? JSON.parse(ctx.rawBody) : undefined;
    } catch {
      parsedBody = undefined;
    }
    return parsedBody;
  };

  for (const cond of rule.matchBody as BodyCondition[]) {
    const p = cond.path.trim();
    if (!p) continue;
    if (p === '$raw') {
      const exists = ctx.rawBody.length > 0;
      results.push(evaluateOperator(exists, ctx.rawBody, cond.operator, cond.value));
    } else {
      const json = ensureParsedBody();
      const { exists, value } = getByDotPath(json, p);
      results.push(evaluateOperator(exists, value, cond.operator, cond.value));
    }
  }

  if (results.length === 0) {
    return true;
  }

  return rule.matchMode === 'any' ? results.some(Boolean) : results.every(Boolean);
}

export function selectMatchingRule(
  rules: ResponseRule[],
  ctx: IncomingRequestContext
): ResponseRule | null {
  const sorted = [...rules].sort((a, b) => a.priority - b.priority);
  const conditionalRules = sorted.filter((r) => !r.isDefault);
  const defaultRules = sorted.filter((r) => r.isDefault);

  for (const rule of conditionalRules) {
    if (evaluateRuleConditions(rule, ctx)) {
      return rule;
    }
  }

  if (defaultRules.length > 0) {
    return defaultRules[0];
  }

  return null;
}
