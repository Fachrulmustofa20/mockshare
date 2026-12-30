export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'ANY';

export type MatchOperator = 'equals' | 'contains' | 'exists' | 'regex';

export interface HeaderCondition {
  key: string;
  operator: MatchOperator;
  value: string;
}

export interface QueryCondition {
  key: string;
  operator: MatchOperator;
  value: string;
}

export interface BodyCondition {
  path: string;
  operator: MatchOperator;
  value: string;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  passthroughUrl: string;
  createdAt: string;
}

export interface Endpoint {
  id: string;
  projectId: string;
  folder: string;
  position?: number;
  method: HttpMethod;
  path: string;
  name: string;
  enabled: boolean;
  passthrough: boolean;
  rulesCount?: number;
  createdAt: string;
}

export interface ResponseRule {
  id: string;
  endpointId: string;
  name: string;
  priority: number;
  isDefault: boolean;
  matchMode: 'all' | 'any';
  matchHeaders: HeaderCondition[];
  matchQuery: QueryCondition[];
  matchBody: BodyCondition[];
  statusCode: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  delayEnabled: boolean;
  delayMs: number;
  createdAt: string;
}

export interface RequestLog {
  id: string;
  projectId: string;
  source?: 'mock' | 'http_client';
  endpointId: string | null;
  ruleId: string | null;
  ruleName: string | null;
  method: string;
  path: string;
  fullUrl: string;
  requestHeaders: Record<string, string>;
  requestQuery: Record<string, string>;
  requestBody: string;
  responseStatus: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  delayMs: number;
  durationMs: number;
  matched: boolean;
  createdAt: string;
}

export interface KeyValueItem {
  key: string;
  value: string;
  enabled: boolean;
}

export type HttpAuthType = 'none' | 'bearer' | 'basic';

export interface HttpAuthConfig {
  type: HttpAuthType;
  token?: string;
  username?: string;
  password?: string;
}

export type HttpBodyType = 'none' | 'json' | 'raw' | 'urlencoded';

export interface Environment {
  id: string;
  projectId: string;
  name: string;
  variables: KeyValueItem[];
  isActive: boolean;
  createdAt: string;
}

export interface SavedHttpRequest {
  id: string;
  projectId: string;
  folder: string;
  position?: number;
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
  createdAt: string;
  updatedAt: string;
}

export interface HttpExecuteResponse {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  durationMs: number;
  sizeBytes: number;
  error?: string;
}

export interface ScriptTestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export interface HttpExample {
  id: string;
  httpRequestId: string;
  projectId: string;
  name: string;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string;
  statusCode: number;
  statusText: string;
  responseHeaders: Record<string, string>;
  responseBody: string;
  createdAt: string;
}
