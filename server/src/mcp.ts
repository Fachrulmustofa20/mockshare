import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'list_projects',
    description: 'List all MockShare projects with their id, name, slug, and pass-through URL.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'create_project',
    description: 'Create a new MockShare project.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Project name' },
        slug: { type: 'string', description: 'Optional URL slug (defaults to slugified name)' },
        description: { type: 'string', description: 'Optional project description' },
        passthroughUrl: { type: 'string', description: 'Optional upstream pass-through base URL' },
      },
      required: ['name'],
    },
  },
  {
    name: 'list_endpoints',
    description: 'List mock endpoints in a project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'create_endpoint',
    description:
      'Create a mock endpoint in a project (and optionally customize its initial default response status/body).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID' },
        method: {
          type: 'string',
          enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'],
          description: 'HTTP method',
        },
        path: { type: 'string', description: 'Endpoint path, e.g. /users/:id' },
        name: { type: 'string', description: 'Optional display name' },
        folder: { type: 'string', description: 'Optional folder path, e.g. Auth/Login' },
        enabled: { type: 'boolean', description: 'Whether endpoint is enabled (default true)' },
        passthrough: { type: 'boolean', description: 'Enable pass-through fallback (default false)' },
        statusCode: { type: 'number', description: 'Optional initial default response status code' },
        responseBody: { type: 'string', description: 'Optional initial default response body (JSON/text)' },
      },
      required: ['projectId', 'method', 'path'],
    },
  },
  {
    name: 'update_endpoint',
    description: 'Update an existing mock endpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        endpointId: { type: 'string', description: 'Endpoint ID' },
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'] },
        path: { type: 'string' },
        name: { type: 'string' },
        folder: { type: 'string' },
        enabled: { type: 'boolean' },
        passthrough: { type: 'boolean' },
      },
      required: ['endpointId'],
    },
  },
  {
    name: 'delete_endpoint',
    description: 'Delete a mock endpoint by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        endpointId: { type: 'string', description: 'Endpoint ID' },
      },
      required: ['endpointId'],
    },
  },
  {
    name: 'list_rules',
    description: 'List conditional response rules for a mock endpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        endpointId: { type: 'string', description: 'Endpoint ID' },
      },
      required: ['endpointId'],
    },
  },
  {
    name: 'create_rule',
    description: 'Create a conditional response rule for a mock endpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        endpointId: { type: 'string', description: 'Endpoint ID' },
        name: { type: 'string', description: 'Rule name' },
        statusCode: { type: 'number', description: 'HTTP status code (default 200)' },
        responseBody: { type: 'string', description: 'Response body string (JSON or text)' },
        responseHeaders: { type: 'object', description: 'Response headers object' },
        priority: { type: 'number', description: 'Rule priority (lower = higher priority)' },
        isDefault: { type: 'boolean', description: 'Use as default fallback rule' },
        matchMode: { type: 'string', enum: ['all', 'any'] },
        matchHeaders: { type: 'array', description: 'Header match conditions' },
        matchQuery: { type: 'array', description: 'Query param match conditions' },
        matchBody: { type: 'array', description: 'Body match conditions' },
        delayEnabled: { type: 'boolean' },
        delayMs: { type: 'number', description: 'Simulated delay in ms (0-30000)' },
      },
      required: ['endpointId', 'name'],
    },
  },
  {
    name: 'update_rule',
    description: 'Update an existing conditional response rule.',
    inputSchema: {
      type: 'object',
      properties: {
        ruleId: { type: 'string', description: 'Rule ID' },
        name: { type: 'string' },
        statusCode: { type: 'number' },
        responseBody: { type: 'string' },
        responseHeaders: { type: 'object' },
        priority: { type: 'number' },
        isDefault: { type: 'boolean' },
        delayEnabled: { type: 'boolean' },
        delayMs: { type: 'number' },
      },
      required: ['ruleId'],
    },
  },
  {
    name: 'get_live_logs',
    description: 'Get recent live request logs for a project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID' },
        source: {
          type: 'string',
          enum: ['mock', 'http', 'all'],
          description: 'Filter by log source (default mock)',
        },
        limit: { type: 'number', description: 'Max logs to return (default 30)' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'clear_logs',
    description: 'Clear live request logs for a project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID' },
        source: { type: 'string', enum: ['mock', 'http'] },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'list_http_requests',
    description: 'List saved HTTP Client requests in a project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'create_http_request',
    description: 'Create a saved HTTP Client request in a project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID' },
        name: { type: 'string', description: 'Request name' },
        method: { type: 'string', description: 'HTTP method (GET, POST, PUT, PATCH, DELETE)' },
        url: { type: 'string', description: 'Target URL' },
        folder: { type: 'string', description: 'Optional folder path' },
        bodyType: { type: 'string', enum: ['none', 'json', 'raw', 'urlencoded'] },
        body: { type: 'string' },
      },
      required: ['projectId', 'name', 'method', 'url'],
    },
  },
  {
    name: 'execute_http_request',
    description: 'Execute an HTTP request through MockShare and return status, headers, and body.',
    inputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string', description: 'HTTP method (GET, POST, etc.)' },
        url: { type: 'string', description: 'Full http:// or https:// URL' },
        headers: { type: 'object', description: 'Optional headers object' },
        body: { type: 'string', description: 'Optional request body' },
        projectId: { type: 'string', description: 'Optional project ID to record in HTTP Client logs' },
      },
      required: ['method', 'url'],
    },
  },
];

async function callLocalApi(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // keep raw text
  }
  return { ok: res.ok, status: res.status, data };
}

async function executeMcpTool(
  baseUrl: string,
  name: string,
  args: Record<string, unknown>
): Promise<{ isError?: boolean; data: unknown }> {
  switch (name) {
    case 'list_projects': {
      const r = await callLocalApi(baseUrl, 'GET', '/api/projects');
      return { isError: !r.ok, data: r.data };
    }
    case 'create_project': {
      const r = await callLocalApi(baseUrl, 'POST', '/api/projects', args);
      return { isError: !r.ok, data: r.data };
    }
    case 'list_endpoints': {
      const projectId = encodeURIComponent(String(args.projectId ?? ''));
      const r = await callLocalApi(baseUrl, 'GET', `/api/projects/${projectId}/endpoints`);
      return { isError: !r.ok, data: r.data };
    }
    case 'create_endpoint': {
      const projectId = encodeURIComponent(String(args.projectId ?? ''));
      const r = await callLocalApi(baseUrl, 'POST', `/api/projects/${projectId}/endpoints`, {
        method: args.method,
        path: args.path,
        name: args.name,
        folder: args.folder,
        enabled: args.enabled,
        passthrough: args.passthrough,
      });
      if (!r.ok) return { isError: true, data: r.data };
      const created = r.data as { id?: string };
      if (
        created?.id &&
        (typeof args.statusCode === 'number' || typeof args.responseBody === 'string')
      ) {
        const rulesRes = await callLocalApi(baseUrl, 'GET', `/api/endpoints/${created.id}/rules`);
        const rules = Array.isArray(rulesRes.data) ? (rulesRes.data as Array<{ id: string }>) : [];
        if (rules[0]?.id) {
          await callLocalApi(baseUrl, 'PATCH', `/api/rules/${rules[0].id}`, {
            ...(typeof args.statusCode === 'number' ? { statusCode: args.statusCode } : {}),
            ...(typeof args.responseBody === 'string' ? { responseBody: args.responseBody } : {}),
          });
        }
      }
      return { data: r.data };
    }
    case 'update_endpoint': {
      const endpointId = encodeURIComponent(String(args.endpointId ?? ''));
      const r = await callLocalApi(baseUrl, 'PATCH', `/api/endpoints/${endpointId}`, args);
      return { isError: !r.ok, data: r.data };
    }
    case 'delete_endpoint': {
      const endpointId = encodeURIComponent(String(args.endpointId ?? ''));
      const r = await callLocalApi(baseUrl, 'DELETE', `/api/endpoints/${endpointId}`);
      return { isError: !r.ok, data: r.data };
    }
    case 'list_rules': {
      const endpointId = encodeURIComponent(String(args.endpointId ?? ''));
      const r = await callLocalApi(baseUrl, 'GET', `/api/endpoints/${endpointId}/rules`);
      return { isError: !r.ok, data: r.data };
    }
    case 'create_rule': {
      const endpointId = encodeURIComponent(String(args.endpointId ?? ''));
      const r = await callLocalApi(baseUrl, 'POST', `/api/endpoints/${endpointId}/rules`, args);
      return { isError: !r.ok, data: r.data };
    }
    case 'update_rule': {
      const ruleId = encodeURIComponent(String(args.ruleId ?? ''));
      const r = await callLocalApi(baseUrl, 'PATCH', `/api/rules/${ruleId}`, args);
      return { isError: !r.ok, data: r.data };
    }
    case 'get_live_logs': {
      const projectId = encodeURIComponent(String(args.projectId ?? ''));
      const source = typeof args.source === 'string' ? args.source : 'mock';
      const limit = typeof args.limit === 'number' ? args.limit : 30;
      const r = await callLocalApi(
        baseUrl,
        'GET',
        `/api/projects/${projectId}/logs?source=${encodeURIComponent(source)}&limit=${limit}`
      );
      return { isError: !r.ok, data: r.data };
    }
    case 'clear_logs': {
      const projectId = encodeURIComponent(String(args.projectId ?? ''));
      const source = typeof args.source === 'string' ? `?source=${encodeURIComponent(args.source)}` : '';
      const r = await callLocalApi(baseUrl, 'DELETE', `/api/projects/${projectId}/logs${source}`);
      return { isError: !r.ok, data: r.data };
    }
    case 'list_http_requests': {
      const projectId = encodeURIComponent(String(args.projectId ?? ''));
      const r = await callLocalApi(baseUrl, 'GET', `/api/projects/${projectId}/http-requests`);
      return { isError: !r.ok, data: r.data };
    }
    case 'create_http_request': {
      const projectId = encodeURIComponent(String(args.projectId ?? ''));
      const r = await callLocalApi(baseUrl, 'POST', `/api/projects/${projectId}/http-requests`, {
        name: args.name,
        method: args.method,
        url: args.url,
        folder: args.folder ?? '',
        bodyType: args.bodyType ?? 'none',
        body: args.body ?? '',
      });
      return { isError: !r.ok, data: r.data };
    }
    case 'execute_http_request': {
      const r = await callLocalApi(baseUrl, 'POST', '/api/http-client/execute', args);
      return { isError: !r.ok, data: r.data };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function createMcpHandlers(getPort: () => number) {
  const handlePost = async (c: Context) => {
    const req = await c.req.json().catch(() => null);
    if (!req || typeof req !== 'object') {
      return c.json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
        400
      );
    }

    const { id, method, params } = req as {
      id?: string | number | null;
      method?: string;
      params?: Record<string, unknown>;
    };

    const sessionId = c.req.header('mcp-session-id') || randomUUID();
    c.header('Mcp-Session-Id', sessionId);

    // Notifications (no id) require 202 Accepted with empty body
    if (id === undefined || method?.startsWith('notifications/')) {
      return c.body(null, 202);
    }

    try {
      if (method === 'initialize') {
        return c.json({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2025-03-26',
            capabilities: { tools: {} },
            serverInfo: { name: 'mockshare', version: '1.2.7' },
          },
        });
      }

      if (method === 'ping') {
        return c.json({ jsonrpc: '2.0', id, result: {} });
      }

      if (method === 'tools/list') {
        return c.json({
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS },
        });
      }

      if (method === 'tools/call') {
        const toolName = String(params?.name ?? '');
        const toolArgs =
          params?.arguments && typeof params.arguments === 'object'
            ? (params.arguments as Record<string, unknown>)
            : {};
        const baseUrl = `http://127.0.0.1:${getPort()}`;
        const out = await executeMcpTool(baseUrl, toolName, toolArgs);
        return c.json({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(out.data, null, 2) }],
            ...(out.isError ? { isError: true } : {}),
          },
        });
      }

      return c.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    } catch (err) {
      return c.json({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP error',
        },
      });
    }
  };

  const handleGet = (c: Context) => {
    c.header('Allow', 'POST, DELETE');
    return c.json({ error: 'Use POST /mcp for Streamable HTTP MCP requests.' }, 405);
  };

  const handleDelete = (c: Context) => c.json({ ok: true });

  return { handlePost, handleGet, handleDelete };
}
