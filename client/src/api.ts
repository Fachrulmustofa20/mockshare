import type { Endpoint, HttpMethod, Project, RequestLog, ResponseRule } from './types';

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
  listLogs: (projectId: string, limit = 100) =>
    request<RequestLog[]>(`/api/projects/${projectId}/logs?limit=${limit}`),
  clearLogs: (projectId: string) =>
    request<{ cleared: boolean }>(`/api/projects/${projectId}/logs`, { method: 'DELETE' }),

  // Settings
  getSettings: () =>
    request<{
      port: number;
      isDesktop: boolean;
      guideSeen: boolean;
      defaultPassthroughUrl: string;
    }>('/api/settings'),
  updateSettings: (data: {
    port?: number;
    guideSeen?: boolean;
    defaultPassthroughUrl?: string;
  }) =>
    request<{
      port: number;
      guideSeen: boolean;
      defaultPassthroughUrl: string;
      isDesktop: boolean;
      redirectUrl: string;
    }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
};
