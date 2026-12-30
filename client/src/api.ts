import type {
  Endpoint,
  Environment,
  HttpExample,
  HttpExecuteResponse,
  HttpMethod,
  Project,
  RequestLog,
  ResponseRule,
  SavedHttpRequest,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Projects
  listProjects: () => request<Project[]>('/api/projects'),
  createProject: (data: {
    name: string;
    slug?: string;
    description?: string;
    passthroughUrl?: string;
  }) =>
    request<Project>('/api/projects', { method: 'POST', body: JSON.stringify(data) }),
  updateProject: (
    id: string,
    data: Partial<{ name: string; slug: string; description: string; passthroughUrl: string }>
  ) =>
    request<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteProject: (id: string) =>
    request<{ deleted: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  // Endpoints
  listEndpoints: (projectId: string) =>
    request<Endpoint[]>(`/api/projects/${projectId}/endpoints`),
  createEndpoint: (
    projectId: string,
    data: {
      folder?: string;
      method: HttpMethod;
      path: string;
      name?: string;
      enabled?: boolean;
      passthrough?: boolean;
    }
  ) =>
    request<Endpoint>(`/api/projects/${projectId}/endpoints`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateEndpoint: (
    id: string,
    data: Partial<{
      folder: string;
      method: HttpMethod;
      path: string;
      name: string;
      enabled: boolean;
      passthrough: boolean;
    }>
  ) =>
    request<Endpoint>(`/api/endpoints/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteEndpoint: (id: string) =>
    request<{ deleted: boolean }>(`/api/endpoints/${id}`, { method: 'DELETE' }),
  reorderEndpoints: (
    projectId: string,
    items: { id: string; folder: string; position: number }[]
  ) =>
    request<{ reordered: boolean }>(`/api/projects/${projectId}/endpoints/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),
  importEndpoints: (
    projectId: string,
    endpoints: {
      folder: string;
      method: HttpMethod;
      path: string;
      name: string;
      rules?: {
        name: string;
        statusCode: number;
        responseHeaders: Record<string, string>;
        responseBody: string;
        isDefault?: boolean;
      }[];
    }[]
  ) =>
    request<{ importedCount: number }>(`/api/projects/${projectId}/import`, {
      method: 'POST',
      body: JSON.stringify({ endpoints }),
    }),
  listFolders: (projectId: string) => request<string[]>(`/api/projects/${projectId}/folders`),
  createFolder: (projectId: string, name: string) =>
    request<{ name: string }>(`/api/projects/${projectId}/folders`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  renameFolder: (projectId: string, oldName: string, newName: string) =>
    request<{ renamed: boolean }>(`/api/projects/${projectId}/folders/rename`, {
      method: 'PATCH',
      body: JSON.stringify({ oldName, newName }),
    }),
  deleteFolder: (projectId: string, folderName: string) =>
    request<{ deleted: boolean; deletedEndpoints: number }>(
      `/api/projects/${projectId}/folders`,
      {
        method: 'DELETE',
        body: JSON.stringify({ folderName }),
      }
    ),

  // Rules
  listRules: (endpointId: string) =>
    request<ResponseRule[]>(`/api/endpoints/${endpointId}/rules`),
  createRule: (endpointId: string, data: Partial<ResponseRule>) =>
    request<ResponseRule>(`/api/endpoints/${endpointId}/rules`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateRule: (ruleId: string, data: Partial<ResponseRule>) =>
    request<ResponseRule>(`/api/rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteRule: (ruleId: string) =>
    request<{ deleted: boolean }>(`/api/rules/${ruleId}`, { method: 'DELETE' }),

  // Logs
  listLogs: (projectId: string, limit = 100, source: 'mock' | 'http_client' = 'mock') =>
    request<RequestLog[]>(`/api/projects/${projectId}/logs?limit=${limit}&source=${source}`),
  clearLogs: (projectId: string, source: 'mock' | 'http_client' = 'mock') =>
    request<{ cleared: boolean }>(`/api/projects/${projectId}/logs?source=${source}`, {
      method: 'DELETE',
    }),

  // Settings
  getSettings: () =>
    request<{
      port: number;
      isDesktop: boolean;
      guideSeen: boolean;
      defaultPassthroughUrl: string;
      logStorageMode?: 'sqlite' | 'memory';
      logMaxCount?: number;
      logRetentionDays?: number;
      localIp?: string;
    }>('/api/settings'),
  updateSettings: (data: {
    port?: number;
    guideSeen?: boolean;
    defaultPassthroughUrl?: string;
    logStorageMode?: 'sqlite' | 'memory';
    logMaxCount?: number;
    logRetentionDays?: number;
  }) =>
    request<{
      port: number;
      guideSeen: boolean;
      defaultPassthroughUrl: string;
      logStorageMode?: 'sqlite' | 'memory';
      logMaxCount?: number;
      logRetentionDays?: number;
      isDesktop: boolean;
      redirectUrl: string;
    }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // HTTP Client
  executeHttpRequest: (data: {
    projectId?: string;
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: string;
  }) =>
    request<HttpExecuteResponse>('/api/http-client/execute', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Environments
  listEnvironments: (projectId: string) =>
    request<Environment[]>(`/api/projects/${projectId}/environments`),
  createEnvironment: (projectId: string, data: Partial<Environment>) =>
    request<Environment>(`/api/projects/${projectId}/environments`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateEnvironment: (envId: string, data: Partial<Environment>) =>
    request<Environment>(`/api/environments/${envId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteEnvironment: (envId: string) =>
    request<{ deleted: boolean }>(`/api/environments/${envId}`, { method: 'DELETE' }),

  // Saved HTTP Requests
  listHttpRequests: (projectId: string) =>
    request<SavedHttpRequest[]>(`/api/projects/${projectId}/http-requests`),
  createHttpRequest: (projectId: string, data: Partial<SavedHttpRequest>) =>
    request<SavedHttpRequest>(`/api/projects/${projectId}/http-requests`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateHttpRequest: (requestId: string, data: Partial<SavedHttpRequest>) =>
    request<SavedHttpRequest>(`/api/http-requests/${requestId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteHttpRequest: (requestId: string) =>
    request<{ deleted: boolean }>(`/api/http-requests/${requestId}`, { method: 'DELETE' }),
  reorderHttpRequests: (
    projectId: string,
    items: { id: string; folder: string; position: number }[]
  ) =>
    request<{ reordered: boolean }>(`/api/projects/${projectId}/http-requests/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),
  listHttpFolders: (projectId: string) =>
    request<string[]>(`/api/projects/${projectId}/http-folders`),
  createHttpFolder: (projectId: string, name: string) =>
    request<{ name: string }>(`/api/projects/${projectId}/http-folders`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  renameHttpFolder: (projectId: string, oldName: string, newName: string) =>
    request<{ renamed: boolean }>(`/api/projects/${projectId}/http-folders/rename`, {
      method: 'PATCH',
      body: JSON.stringify({ oldName, newName }),
    }),
  deleteHttpFolder: (projectId: string, folderName: string) =>
    request<{ deleted: boolean; deletedRequests: number }>(
      `/api/projects/${projectId}/http-folders`,
      {
        method: 'DELETE',
        body: JSON.stringify({ folderName }),
      }
    ),
  listHttpExamples: (projectId: string) =>
    request<HttpExample[]>(`/api/projects/${projectId}/http-examples`),
  createHttpExample: (
    requestId: string,
    data: {
      name: string;
      method: string;
      url: string;
      requestHeaders: Record<string, string>;
      requestBody: string;
      statusCode: number;
      statusText: string;
      responseHeaders: Record<string, string>;
      responseBody: string;
    }
  ) =>
    request<HttpExample>(`/api/http-requests/${requestId}/examples`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateHttpExample: (exampleId: string, data: { name: string }) =>
    request<HttpExample>(`/api/http-examples/${exampleId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteHttpExample: (exampleId: string) =>
    request<{ deleted: boolean }>(`/api/http-examples/${exampleId}`, { method: 'DELETE' }),
  getDefaultExportDir: () => request<{ dir: string }>('/api/export/default-dir'),
  pickExportPath: (defaultName: string) =>
    request<{ filePath: string | null; cancelled: boolean }>('/api/export/pick-path', {
      method: 'POST',
      body: JSON.stringify({ defaultName }),
    }),
  saveExportFile: (filePath: string, content: string) =>
    request<{ saved: boolean; path: string }>('/api/export/save-file', {
      method: 'POST',
      body: JSON.stringify({ filePath, content }),
    }),
};
