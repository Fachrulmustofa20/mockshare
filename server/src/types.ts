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
  path: string; // e.g. "user.role", "amount", or "$raw"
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
  position: number;
  method: HttpMethod;
  path: string;
  name: string;
  enabled: boolean;
  passthrough: boolean;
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
