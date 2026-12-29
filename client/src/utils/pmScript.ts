import type { HttpExecuteResponse, ScriptTestResult } from '../types';

export function interpolateVariables(
  input: string,
  vars: Record<string, string>
): string {
  if (!input) return input;
  return input.replace(/\{\{([^}]+)\}\}/g, (full, rawKey: string) => {
    const key = rawKey.trim();
    if (key in vars) return vars[key];
    if (key === '$timestamp') return String(Math.floor(Date.now() / 1000));
    if (key === '$isoTimestamp') return new Date().toISOString();
    if (key === '$randomInt') return String(Math.floor(Math.random() * 1000));
    if (key === '$guid') {
      return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    return full;
  });
}

function createExpect(actual: unknown, negated = false) {
  const assert = (cond: boolean, msg: string) => {
    const ok = negated ? !cond : cond;
    if (!ok) {
      throw new Error(negated ? `Expected NOT: ${msg}` : msg);
    }
  };

  const api = {
    get to() {
      return api;
    },
    get be() {
      return api;
    },
    get been() {
      return api;
    },
    get is() {
      return api;
    },
    get that() {
      return api;
    },
    get which() {
      return api;
    },
    get and() {
      return api;
    },
    get has() {
      return api;
    },
    get have() {
      return api;
    },
    get with() {
      return api;
    },
    get not() {
      return createExpect(actual, !negated);
    },
    equal(expected: unknown) {
      assert(actual === expected, `Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`);
      return api;
    },
    eql(expected: unknown) {
      assert(
        JSON.stringify(actual) === JSON.stringify(expected),
        `Expected ${JSON.stringify(actual)} to deeply equal ${JSON.stringify(expected)}`
      );
      return api;
    },
    a(typeName: string) {
      const actualType = Array.isArray(actual) ? 'array' : actual === null ? 'null' : typeof actual;
      assert(actualType === typeName.toLowerCase(), `Expected ${actualType} to be a ${typeName}`);
      return api;
    },
    an(typeName: string) {
      return api.a(typeName);
    },
    include(needle: unknown) {
      if (typeof actual === 'string') {
        assert(actual.includes(String(needle)), `Expected "${actual}" to include "${String(needle)}"`);
      } else if (Array.isArray(actual)) {
        assert(actual.includes(needle), `Expected array to include ${JSON.stringify(needle)}`);
      } else if (actual && typeof actual === 'object') {
        assert(String(needle) in (actual as Record<string, unknown>), `Expected object to include key "${String(needle)}"`);
      } else {
        assert(false, `Cannot check include on ${typeof actual}`);
      }
      return api;
    },
    property(key: string, value?: unknown) {
      const hasProp =
        actual !== null &&
        typeof actual === 'object' &&
        Object.prototype.hasOwnProperty.call(actual, key);
      assert(hasProp, `Expected object to have property "${key}"`);
      if (arguments.length > 1 && hasProp) {
        const propVal = (actual as Record<string, unknown>)[key];
        assert(propVal === value, `Expected property "${key}" (${JSON.stringify(propVal)}) to equal ${JSON.stringify(value)}`);
      }
      return api;
    },
    below(n: number) {
      assert(typeof actual === 'number' && actual < n, `Expected ${String(actual)} to be below ${n}`);
      return api;
    },
    above(n: number) {
      assert(typeof actual === 'number' && actual > n, `Expected ${String(actual)} to be above ${n}`);
      return api;
    },
    oneOf(list: unknown[]) {
      assert(Array.isArray(list) && list.includes(actual), `Expected ${JSON.stringify(actual)} to be one of ${JSON.stringify(list)}`);
      return api;
    },
    get ok() {
      assert(Boolean(actual), `Expected ${JSON.stringify(actual)} to be truthy`);
      return api;
    },
    get true() {
      assert(actual === true, `Expected ${JSON.stringify(actual)} to be true`);
      return api;
    },
    get false() {
      assert(actual === false, `Expected ${JSON.stringify(actual)} to be false`);
      return api;
    },
  };
  return api;
}

export interface ScriptExecutionResult {
  envVars: Record<string, string>;
  requestHeaders: Record<string, string>;
  requestUrl: string;
  requestBody: string;
  tests: ScriptTestResult[];
  logs: string[];
  error?: string;
}

export function executePmScript(
  script: string,
  context: {
    phase: 'pre-request' | 'test';
    envVars: Record<string, string>;
    request: {
      method: string;
      url: string;
      headers: Record<string, string>;
      body: string;
    };
    response?: HttpExecuteResponse;
  }
): ScriptExecutionResult {
  const nextEnv = { ...context.envVars };
  const nextHeaders = { ...context.request.headers };
  let nextUrl = context.request.url;
  let nextBody = context.request.body;
  const tests: ScriptTestResult[] = [];
  const logs: string[] = [];

  if (!script.trim()) {
    return {
      envVars: nextEnv,
      requestHeaders: nextHeaders,
      requestUrl: nextUrl,
      requestBody: nextBody,
      tests,
      logs,
    };
  }

  const lowerRespHeaders: Record<string, string> = {};
  if (context.response) {
    for (const [k, v] of Object.entries(context.response.headers)) {
      lowerRespHeaders[k.toLowerCase()] = v;
    }
  }

  const pm = {
    environment: {
      get: (key: string) => nextEnv[key],
      set: (key: string, value: unknown) => {
        nextEnv[key] = String(value ?? '');
      },
      unset: (key: string) => {
        delete nextEnv[key];
      },
      toObject: () => ({ ...nextEnv }),
    },
    variables: {
      get: (key: string) => nextEnv[key],
      set: (key: string, value: unknown) => {
        nextEnv[key] = String(value ?? '');
      },
      replaceIn: (tpl: string) => interpolateVariables(String(tpl ?? ''), nextEnv),
    },
    request: {
      method: context.request.method,
      get url() {
        return nextUrl;
      },
      set url(val: string) {
        nextUrl = String(val);
      },
      headers: {
        get: (key: string) => nextHeaders[key],
        upsert: (item: { key: string; value: string }) => {
          if (item?.key) nextHeaders[item.key] = String(item.value ?? '');
        },
        add: (item: { key: string; value: string }) => {
          if (item?.key) nextHeaders[item.key] = String(item.value ?? '');
        },
        remove: (key: string) => {
          delete nextHeaders[key];
        },
      },
      body: {
        raw: nextBody,
        update: (val: string) => {
          nextBody = String(val ?? '');
        },
      },
    },
    response: context.response
      ? {
          code: context.response.status,
          status: context.response.statusText,
          responseTime: context.response.durationMs,
          text: () => context.response?.body ?? '',
          json: () => JSON.parse(context.response?.body ?? 'null'),
          headers: {
            get: (key: string) => lowerRespHeaders[key.toLowerCase()],
            has: (key: string) => key.toLowerCase() in lowerRespHeaders,
          },
          to: {
            have: {
              status: (code: number) => {
                if (context.response?.status !== code) {
                  throw new Error(`Expected status ${code}, got ${context.response?.status}`);
                }
              },
            },
          },
        }
      : undefined,
    test: (name: string, fn: () => void) => {
      try {
        fn();
        tests.push({ name, passed: true });
      } catch (err) {
        tests.push({
          name,
          passed: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
    expect: (actual: unknown) => createExpect(actual, false),
  };

  const sandboxConsole = {
    log: (...args: unknown[]) => {
      logs.push(
        args
          .map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a)))
          .join(' ')
      );
    },
    warn: (...args: unknown[]) => sandboxConsole.log('[WARN]', ...args),
    error: (...args: unknown[]) => sandboxConsole.log('[ERROR]', ...args),
  };

  try {
    const runner = new Function('pm', 'console', `"use strict";\n${script}`);
    runner(pm, sandboxConsole);
    return {
      envVars: nextEnv,
      requestHeaders: nextHeaders,
      requestUrl: nextUrl,
      requestBody: nextBody,
      tests,
      logs,
    };
  } catch (err) {
    return {
      envVars: nextEnv,
      requestHeaders: nextHeaders,
      requestUrl: nextUrl,
      requestBody: nextBody,
      tests,
      logs,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
