import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Folder,
  Loader2,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type {
  Environment,
  HttpAuthConfig,
  HttpBodyType,
  HttpExecuteResponse,
  HttpMethod,
  KeyValueItem,
  SavedHttpRequest,
  ScriptTestResult,
} from '../types';
import { isCurlCommand, parseCurlCommand } from '../utils/curl';
import { executePmScript, interpolateVariables } from '../utils/pmScript';
import { EnvironmentModal } from './EnvironmentModal';
import { HttpRequestsSidebar } from './HttpRequestsSidebar';
import { SaveMockExampleModal } from './SaveMockExampleModal';
import { Button } from './ui/Button';
import { Dropdown } from './ui/Dropdown';
import { EnvInput } from './ui/EnvInput';
import { Input } from './ui/Input';
import { JsonCodeEditor, JsonCodeViewer } from './ui/JsonCode';
import { LoadingOverlay } from './ui/LoadingOverlay';
import { ResizeHandle } from './ui/ResizeHandle';

interface HttpClientPanelProps {
  projectId: string;
  refreshKey?: number;
  onSaveAsMock: (params: {
    method: HttpMethod;
    path: string;
    endpointName: string;
    ruleName: string;
    isDefault: boolean;
    statusCode: number;
    responseHeaders: Record<string, string>;
    responseBody: string;
  }) => Promise<void>;
}

type ReqTab = 'params' | 'auth' | 'headers' | 'body' | 'scripts';
type RespTab = 'body' | 'headers' | 'tests' | 'console';

interface TempResponseSnapshot {
  response: HttpExecuteResponse | null;
  testResults: ScriptTestResult[];
  consoleLogs: string[];
  scriptError: string | null;
}

// Temporary in-memory cache (cleared automatically when the app closes; never persisted to disk)
const tempResponseCache = new Map<string, TempResponseSnapshot>();
const tempLastRequestByProject = new Map<string, string>();

function getTempCacheKey(projectId: string, requestId: string): string {
  return requestId || `__draft__:${projectId}`;
}

function emptyDraft(): Omit<SavedHttpRequest, 'id' | 'projectId' | 'createdAt' | 'updatedAt'> {
  return {
    folder: '',
    name: 'New HTTP Request',
    method: 'GET',
    url: 'https://jsonplaceholder.typicode.com/todos/1',
    params: [],
    headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }],
    auth: { type: 'none', token: '', username: '', password: '' },
    bodyType: 'none',
    body: '{\n  "example": true\n}',
    preRequestScript: '',
    testScript: '',
  };
}

function extractPathFromRawUrl(rawUrl: string): string {
  const clean = rawUrl.split('?')[0].split('#')[0].trim();
  if (!clean) return '/';
  try {
    if (/^https?:\/\//i.test(clean)) {
      return new URL(clean).pathname || '/';
    }
  } catch {
    // fallback below
  }
  const stripped = clean.replace(/^https?:\/\/[^/]*/i, '').replace(/^\{\{[^}]+\}\}/, '');
  return stripped.startsWith('/') ? stripped : `/${stripped}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function HttpClientPanel({
  projectId,
  refreshKey = 0,
  onSaveAsMock,
}: HttpClientPanelProps) {
  const [savedRequests, setSavedRequests] = useState<SavedHttpRequest[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [activeRequestId, setActiveRequestId] = useState<string>('');

  const [folder, setFolder] = useState('');
  const [name, setName] = useState('New HTTP Request');
  const [method, setMethod] = useState('GET');
  const [url, setUrl] = useState('https://jsonplaceholder.typicode.com/todos/1');
  const [params, setParams] = useState<KeyValueItem[]>([]);
  const [headers, setHeaders] = useState<KeyValueItem[]>([
    { key: 'Content-Type', value: 'application/json', enabled: true },
  ]);
  const [auth, setAuth] = useState<HttpAuthConfig>({ type: 'none' });
  const [bodyType, setBodyType] = useState<HttpBodyType>('none');
  const [body, setBody] = useState('{\n  "example": true\n}');
  const [preRequestScript, setPreRequestScript] = useState('');
  const [testScript, setTestScript] = useState('');

  const [reqTab, setReqTab] = useState<ReqTab>('params');
  const [respTab, setRespTab] = useState<RespTab>('body');
  const [sending, setSending] = useState(false);
  const [savingReq, setSavingReq] = useState(false);
  const [response, setResponse] = useState<HttpExecuteResponse | null>(null);
  const [testResults, setTestResults] = useState<ScriptTestResult[]>([]);
  const [consoleLogs, setConsoleLogs] = useState<string[]>([]);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [prettyBody, setPrettyBody] = useState(true);
  const [respSearch, setRespSearch] = useState('');
  const [copiedResp, setCopiedResp] = useState(false);
  const [envModalOpen, setEnvModalOpen] = useState(false);
  const [saveMockOpen, setSaveMockOpen] = useState(false);
  const [savedMockToast, setSavedMockToast] = useState<string | null>(null);
  const [sidebarWidthPct, setSidebarWidthPct] = useState(22);
  const [requestHeightPct, setRequestHeightPct] = useState(50);

  const mainSplitRef = useRef<HTMLDivElement>(null);
  const reqRespSplitRef = useRef<HTMLDivElement>(null);

  const loadWorkspace = async () => {
    if (!projectId) return;
    const [reqs, folderList, envs] = await Promise.all([
      api.listHttpRequests(projectId),
      api.listHttpFolders(projectId),
      api.listEnvironments(projectId),
    ]);
    setSavedRequests(reqs);
    setFolders(folderList);
    setEnvironments(envs);
    if (reqs.length > 0 && !activeRequestId) {
      const rememberedId = tempLastRequestByProject.get(projectId);
      const target = (rememberedId ? reqs.find((r) => r.id === rememberedId) : null) ?? reqs[0];
      loadRequestIntoEditor(target);
    }
  };

  useEffect(() => {
    setActiveRequestId('');
    const cachedDraft = tempResponseCache.get(getTempCacheKey(projectId, ''));
    setResponse(cachedDraft?.response ?? null);
    setTestResults(cachedDraft?.testResults ?? []);
    setConsoleLogs(cachedDraft?.consoleLogs ?? []);
    setScriptError(cachedDraft?.scriptError ?? null);
    loadWorkspace();
  }, [projectId]);

  useEffect(() => {
    if (refreshKey > 0) {
      loadWorkspace();
    }
  }, [refreshKey]);

  const loadRequestIntoEditor = (req: SavedHttpRequest) => {
    setActiveRequestId(req.id);
    if (projectId) {
      tempLastRequestByProject.set(projectId, req.id);
    }
    setFolder(req.folder || '');
    setName(req.name);
    setMethod(req.method || 'GET');
    setUrl(req.url || '');
    setParams(req.params ?? []);
    setHeaders(req.headers.length > 0 ? req.headers : [{ key: '', value: '', enabled: true }]);
    setAuth(req.auth ?? { type: 'none' });
    setBodyType((req.bodyType as HttpBodyType) || 'none');
    setBody(req.body || '');
    setPreRequestScript(req.preRequestScript || '');
    setTestScript(req.testScript || '');
    const cached = tempResponseCache.get(getTempCacheKey(projectId, req.id));
    setResponse(cached?.response ?? null);
    setTestResults(cached?.testResults ?? []);
    setConsoleLogs(cached?.consoleLogs ?? []);
    setScriptError(cached?.scriptError ?? null);
  };

  const resetToNewDraft = (targetFolder = '') => {
    const d = emptyDraft();
    setActiveRequestId('');
    if (projectId) {
      tempLastRequestByProject.delete(projectId);
    }
    setFolder(targetFolder);
    setName(d.name);
    setMethod(d.method);
    setUrl(d.url);
    setParams(d.params);
    setHeaders(d.headers);
    setAuth(d.auth);
    setBodyType(d.bodyType);
    setBody(d.body);
    setPreRequestScript(d.preRequestScript);
    setTestScript(d.testScript);
    const cached = tempResponseCache.get(getTempCacheKey(projectId, ''));
    setResponse(cached?.response ?? null);
    setTestResults(cached?.testResults ?? []);
    setConsoleLogs(cached?.consoleLogs ?? []);
    setScriptError(cached?.scriptError ?? null);
  };

  const activeEnv = useMemo(
    () => environments.find((e) => e.isActive) ?? null,
    [environments]
  );

  const envVarsMap = useMemo(() => {
    const map: Record<string, string> = {};
    if (activeEnv) {
      for (const v of activeEnv.variables) {
        if (v.enabled && v.key.trim()) {
          map[v.key.trim()] = v.value;
        }
      }
    }
    return map;
  }, [activeEnv]);

  const persistEnvUpdates = async (updatedVars: Record<string, string>) => {
    const changed =
      Object.keys(updatedVars).length !== Object.keys(envVarsMap).length ||
      Object.entries(updatedVars).some(([k, v]) => envVarsMap[k] !== v);
    if (!changed) return;

    const nextVariables: KeyValueItem[] = Object.entries(updatedVars).map(([key, value]) => ({
      key,
      value,
      enabled: true,
    }));

    if (activeEnv) {
      const updated = await api.updateEnvironment(activeEnv.id, { variables: nextVariables });
      setEnvironments((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    } else if (projectId) {
      const created = await api.createEnvironment(projectId, {
        name: 'Default Environment',
        variables: nextVariables,
        isActive: true,
      });
      setEnvironments((prev) => [...prev, created]);
    }
  };

  const handleSaveRequest = async () => {
    if (!projectId) return;
    setSavingReq(true);
    try {
      const payload = {
        folder,
        name: name.trim() || `${method} ${extractPathFromRawUrl(url)}`,
        method,
        url,
        params: params.filter((p) => p.key.trim()),
        headers: headers.filter((h) => h.key.trim()),
        auth,
        bodyType,
        body,
        preRequestScript,
        testScript,
      };
      if (activeRequestId) {
        const updated = await api.updateHttpRequest(activeRequestId, payload);
        setSavedRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      } else {
        const created = await api.createHttpRequest(projectId, payload);
        setSavedRequests((prev) => [...prev, created]);
        setActiveRequestId(created.id);
      }
      if (folder && !folders.includes(folder)) {
        setFolders((prev) => [...prev, folder].sort((a, b) => a.localeCompare(b)));
      }
    } finally {
      setSavingReq(false);
    }
  };

  const handleSend = async () => {
    setSending(true);
    setScriptError(null);
    setTestResults([]);
    setConsoleLogs([]);

    try {
      let currentVars = { ...envVarsMap };

      // Build initial headers
      const reqHeaders: Record<string, string> = {};
      for (const h of headers) {
        if (h.enabled && h.key.trim()) {
          reqHeaders[h.key.trim()] = h.value;
        }
      }
      if (auth.type === 'bearer' && auth.token) {
        reqHeaders['Authorization'] = `Bearer ${auth.token}`;
      } else if (auth.type === 'basic') {
        const encoded = btoa(`${auth.username ?? ''}:${auth.password ?? ''}`);
        reqHeaders['Authorization'] = `Basic ${encoded}`;
      }

      if (bodyType === 'json' && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-type')) {
        reqHeaders['Content-Type'] = 'application/json';
      } else if (
        bodyType === 'urlencoded' &&
        !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-type')
      ) {
        reqHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
      }

      let targetUrl = url.trim();
      const enabledParams = params.filter((p) => p.enabled && p.key.trim());
      if (enabledParams.length > 0) {
        const qs = enabledParams
          .map((p) => `${encodeURIComponent(p.key.trim())}=${encodeURIComponent(p.value)}`)
          .join('&');
        targetUrl += (targetUrl.includes('?') ? '&' : '?') + qs;
      }

      const rawBody = bodyType === 'none' ? '' : body;

      // 1. Run Pre-request Script
      const allLogs: string[] = [];
      let effectiveHeaders = reqHeaders;
      let effectiveUrl = targetUrl;
      let effectiveBody = rawBody;

      if (preRequestScript.trim()) {
        const preRes = executePmScript(preRequestScript, {
          phase: 'pre-request',
          envVars: currentVars,
          request: {
            method,
            url: targetUrl,
            headers: reqHeaders,
            body: rawBody,
          },
        });
        currentVars = preRes.envVars;
        effectiveHeaders = preRes.requestHeaders;
        effectiveUrl = preRes.requestUrl;
        effectiveBody = preRes.requestBody;
        allLogs.push(...preRes.logs);
        if (preRes.error) {
          setScriptError(`Pre-request Script Error: ${preRes.error}`);
        }
      }

      // 2. Interpolate {{variables}}
      const finalUrl = interpolateVariables(effectiveUrl, currentVars);
      const finalHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(effectiveHeaders)) {
        finalHeaders[interpolateVariables(k, currentVars)] = interpolateVariables(v, currentVars);
      }
      const finalBody = interpolateVariables(effectiveBody, currentVars);

      // 3. Execute HTTP Request via backend proxy
      const execRes = await api.executeHttpRequest({
        projectId,
        method,
        url: finalUrl,
        headers: finalHeaders,
        body: finalBody,
      });
      setResponse(execRes);

      // 4. Run Post-response (Tests) Script
      let nextTests: ScriptTestResult[] = [];
      let nextScriptError: string | null = null;
      if (testScript.trim() && execRes.ok) {
        const testRes = executePmScript(testScript, {
          phase: 'test',
          envVars: currentVars,
          request: {
            method,
            url: finalUrl,
            headers: finalHeaders,
            body: finalBody,
          },
          response: execRes,
        });
        currentVars = testRes.envVars;
        nextTests = testRes.tests;
        setTestResults(nextTests);
        allLogs.push(...testRes.logs);
        if (testRes.error) {
          nextScriptError = `Tests Script Error: ${testRes.error}`;
          setScriptError(nextScriptError);
        }
      }

      setConsoleLogs(allLogs);
      tempResponseCache.set(getTempCacheKey(projectId, activeRequestId), {
        response: execRes,
        testResults: nextTests,
        consoleLogs: allLogs,
        scriptError: nextScriptError,
      });
      await persistEnvUpdates(currentVars);
    } catch (err) {
      const errResp: HttpExecuteResponse = {
        ok: false,
        status: 0,
        statusText: 'Error',
        headers: {},
        body: '',
        durationMs: 0,
        sizeBytes: 0,
        error: err instanceof Error ? err.message : 'Request failed',
      };
      setResponse(errResp);
      tempResponseCache.set(getTempCacheKey(projectId, activeRequestId), {
        response: errResp,
        testResults: [],
        consoleLogs: [],
        scriptError: null,
      });
    } finally {
      setSending(false);
    }
  };

  const formattedResponseBody = useMemo(() => {
    if (!response) return '';
    if (!prettyBody) return response.body;
    try {
      return JSON.stringify(JSON.parse(response.body), null, 2);
    } catch {
      return response.body;
    }
  }, [response, prettyBody]);

  const existingFolders = useMemo(
    () =>
      Array.from(
        new Set([...folders, ...savedRequests.map((r) => r.folder.trim()).filter(Boolean)])
      ).sort((a, b) => a.localeCompare(b)),
    [folders, savedRequests]
  );

  const passedCount = testResults.filter((t) => t.passed).length;
  const mockCompatibleMethod: HttpMethod = (
    ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? method : 'ANY'
  ) as HttpMethod;

  return (
    <div ref={mainSplitRef} className="flex flex-1 flex-col overflow-hidden bg-white md:flex-row">
      <div
        data-tour="http-sidebar"
        style={{ '--http-sidebar-width': `${sidebarWidthPct}%` } as React.CSSProperties}
        className="max-h-64 shrink-0 overflow-hidden border-b border-[#E7E5E0] md:max-h-none md:w-[var(--http-sidebar-width)] md:border-b-0"
      >
        <HttpRequestsSidebar
        requests={savedRequests}
        folders={existingFolders}
        activeRequestId={activeRequestId}
        environments={environments}
        activeEnvId={activeEnv?.id ?? ''}
        onSelectEnvironment={async (envId) => {
          if (!envId) {
            if (activeEnv) {
              const updated = await api.updateEnvironment(activeEnv.id, { isActive: false });
              setEnvironments((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
            }
            return;
          }
          const updated = await api.updateEnvironment(envId, { isActive: true });
          setEnvironments((prev) =>
            prev.map((e) => ({ ...e, isActive: e.id === updated.id }))
          );
        }}
        onOpenEnvModal={() => setEnvModalOpen(true)}
        onSelectRequest={loadRequestIntoEditor}
        onNewRequest={(targetFolder = '') => resetToNewDraft(targetFolder)}
        onDeleteRequest={async (req) => {
          await api.deleteHttpRequest(req.id);
          tempResponseCache.delete(getTempCacheKey(projectId, req.id));
          setSavedRequests((prev) => prev.filter((item) => item.id !== req.id));
          if (activeRequestId === req.id) resetToNewDraft('');
        }}
        onCreateFolder={async (folderName) => {
          await api.createHttpFolder(projectId, folderName);
          await loadWorkspace();
        }}
        onMoveToFolder={async (requestId, targetFolder) => {
          const req = savedRequests.find((r) => r.id === requestId);
          if (!req || req.folder === targetFolder) return;
          await api.updateHttpRequest(requestId, { folder: targetFolder });
          if (activeRequestId === requestId) setFolder(targetFolder);
          await loadWorkspace();
        }}
        onReorderRequests={async (items) => {
          setSavedRequests((prev) => {
            const orderMap = new Map(items.map((item) => [item.id, item]));
            return [...prev]
              .map((r) => {
                const next = orderMap.get(r.id);
                return next ? { ...r, folder: next.folder, position: next.position } : r;
              })
              .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
          });
          await api.reorderHttpRequests(projectId, items);
          await loadWorkspace();
        }}
        onRenameFolder={async (oldName, newName) => {
          await api.renameHttpFolder(projectId, oldName, newName);
          if (folder === oldName) setFolder(newName);
          await loadWorkspace();
        }}
        onDeleteFolder={async (folderName) => {
          await api.deleteHttpFolder(projectId, folderName);
          if (folder === folderName) resetToNewDraft('');
          await loadWorkspace();
        }}
      />
      </div>

      <ResizeHandle
        containerRef={mainSplitRef}
        minPct={14}
        maxPct={42}
        breakpoint="md"
        onResize={setSidebarWidthPct}
      />

      {/* Main HTTP Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Request Name & URL Bar */}
        <div className="space-y-2.5 border-b border-[#EFECE6] bg-[#FAF9F6]/60 px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Folder className="h-3.5 w-3.5 shrink-0 text-[#247BA0]" />
                <Dropdown
                  ariaLabel="Request Folder"
                  value={folder}
                  onChange={setFolder}
                  triggerClassName="max-w-[150px] bg-white text-xs"
                  options={[
                    { value: '', label: 'No Folder' },
                    ...existingFolders.map((f) => ({ value: f, label: f })),
                  ]}
                />
              </div>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Request name"
                className="max-w-sm flex-1 border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold hover:border-[#E2DFD7] focus:border-[#247BA0] focus:bg-white"
              />
            </div>
            {savedMockToast && (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#70C1B3]/20 px-2.5 py-1 text-xs font-medium text-[#265C53]">
                <Check className="h-3.5 w-3.5" />
                {savedMockToast}
              </span>
            )}
          </div>

          <div data-tour="http-url-bar" className="flex items-center gap-2">
            <Dropdown
              ariaLabel="HTTP Method"
              value={method}
              onChange={setMethod}
              triggerClassName="w-28 bg-white font-mono font-semibold"
              options={[
                { value: 'GET', label: 'GET' },
                { value: 'POST', label: 'POST' },
                { value: 'PUT', label: 'PUT' },
                { value: 'PATCH', label: 'PATCH' },
                { value: 'DELETE', label: 'DELETE' },
              ]}
            />
            <EnvInput
              value={url}
              envVars={envVarsMap}
              onChange={(e) => setUrl(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text') ?? '';
                if (!isCurlCommand(pasted)) return;
                try {
                  const parsedCurl = parseCurlCommand(pasted);
                  e.preventDefault();
                  setMethod(
                    ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(parsedCurl.method)
                      ? parsedCurl.method
                      : 'GET'
                  );
                  setUrl(parsedCurl.baseUrl);
                  setParams(parsedCurl.params);
                  setHeaders(
                    parsedCurl.headers.length > 0
                      ? parsedCurl.headers
                      : [{ key: 'Content-Type', value: 'application/json', enabled: true }]
                  );
                  setAuth(parsedCurl.auth);
                  setBodyType(parsedCurl.bodyType);
                  setBody(parsedCurl.body);
                  if (!name.trim() || name === 'New HTTP Request') {
                    setName(parsedCurl.name);
                  }
                  setSavedMockToast('Imported from cURL');
                  setTimeout(() => setSavedMockToast(null), 2500);
                } catch {
                  // Fallback to normal paste if invalid cURL
                }
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  handleSend();
                }
              }}
              placeholder="Paste URL or cURL command (e.g. https://api.example.com/v1/users)"
              wrapperClassName="flex-1 bg-white"
              className="py-2"
            />
            <Button variant="primary" onClick={handleSend} disabled={sending}>
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {sending ? 'Sending...' : 'Send'}
            </Button>
            <Button variant="secondary" onClick={handleSaveRequest} disabled={savingReq}>
              {savingReq ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {savingReq ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </div>

        {/* Request Config + Response Split */}
        <div ref={reqRespSplitRef} className="flex flex-1 flex-col overflow-hidden">
          {/* Request Tabs */}
          <div
            data-tour="http-request-tabs"
            style={{ '--http-req-height': `${requestHeightPct}%` } as React.CSSProperties}
            className="flex min-h-[160px] shrink-0 flex-col overflow-hidden md:h-[var(--http-req-height)]"
          >
            <div className="flex items-center gap-1 border-b border-[#EFECE6] bg-[#FAF9F6] px-5 pt-2">
              {(
                [
                  ['params', `Params (${params.filter((p) => p.enabled && p.key).length})`],
                  ['auth', 'Auth'],
                  ['headers', `Headers (${headers.filter((h) => h.enabled && h.key).length})`],
                  ['body', 'Body'],
                  ['scripts', 'Script'],
                ] as [ReqTab, string][]
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setReqTab(tabId)}
                  className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
                    reqTab === tabId
                      ? 'border-[#247BA0] text-[#247BA0]'
                      : 'border-transparent text-[#50514F]/70 hover:text-[#50514F]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {reqTab === 'params' && (
                <KeyValueEditor
                  rows={params}
                  envVars={envVarsMap}
                  onChange={setParams}
                  keyPlaceholder="Query param"
                />
              )}

              {reqTab === 'headers' && (
                <KeyValueEditor
                  rows={headers}
                  envVars={envVarsMap}
                  onChange={setHeaders}
                  keyPlaceholder="Header name"
                />
              )}

              {reqTab === 'auth' && (
                <div className="max-w-md space-y-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                      Authorization Type
                    </label>
                    <Dropdown
                      ariaLabel="Authorization Type"
                      value={auth.type}
                      onChange={(t) => setAuth((prev) => ({ ...prev, type: t as HttpAuthConfig['type'] }))}
                      options={[
                        { value: 'none', label: 'No Auth' },
                        { value: 'bearer', label: 'Bearer Token' },
                        { value: 'basic', label: 'Basic Auth' },
                      ]}
                    />
                  </div>
                  {auth.type === 'bearer' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                        Bearer Token (supports {'{{token}}'})
                      </label>
                      <EnvInput
                        value={auth.token ?? ''}
                        envVars={envVarsMap}
                        onChange={(e) => setAuth((prev) => ({ ...prev, token: e.target.value }))}
                        placeholder="{{token}}"
                        wrapperClassName="w-full"
                      />
                    </div>
                  )}
                  {auth.type === 'basic' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                          Username
                        </label>
                        <Input
                          value={auth.username ?? ''}
                          onChange={(e) =>
                            setAuth((prev) => ({ ...prev, username: e.target.value }))
                          }
                          className="w-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                          Password
                        </label>
                        <Input
                          type="password"
                          value={auth.password ?? ''}
                          onChange={(e) =>
                            setAuth((prev) => ({ ...prev, password: e.target.value }))
                          }
                          className="w-full text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {reqTab === 'body' && (
                <div className="flex h-full flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <div data-tour="http-url-bar" className="flex items-center gap-2">
                      {(['none', 'json', 'raw', 'urlencoded'] as HttpBodyType[]).map((bt) => (
                        <button
                          key={bt}
                          type="button"
                          onClick={() => setBodyType(bt)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                            bodyType === bt
                              ? 'bg-[#247BA0]/12 text-[#247BA0]'
                              : 'text-[#50514F]/70 hover:bg-[#F5F5F4]'
                          }`}
                        >
                          {bt.toUpperCase()}
                        </button>
                      ))}
                    </div>
                    {bodyType === 'json' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          try {
                            setBody(JSON.stringify(JSON.parse(body), null, 2));
                          } catch {
                            // ignore invalid JSON
                          }
                        }}
                      >
                        <Sparkles className="h-3 w-3 text-[#247BA0]" /> Format JSON
                      </Button>
                    )}
                  </div>
                  {bodyType === 'none' ? (
                    <p className="py-4 text-xs text-[#50514F]/60">
                      This request does not have a body.
                    </p>
                  ) : (
                    <JsonCodeEditor
                      value={body}
                      onChange={setBody}
                      highlightJson={bodyType === 'json'}
                      placeholder={
                        bodyType === 'json' ? '{\n  "key": "value"\n}' : 'Enter request body...'
                      }
                      className="min-h-[160px] flex-1"
                    />
                  )}
                </div>
              )}

              {reqTab === 'scripts' && (
                <div className="grid h-full grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Before Request Script */}
                  <div className="flex min-h-[140px] flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[#50514F]">
                        Before Request Script
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            setPreRequestScript((s) =>
                              `${s}\npm.environment.set("timestamp", Date.now());`.trim()
                            )
                          }
                        >
                          + Timestamp
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            setPreRequestScript((s) =>
                              `${s}\npm.request.headers.upsert({ key: "X-Request-Time", value: String(Date.now()) });`.trim()
                            )
                          }
                        >
                          + Header
                        </Button>
                      </div>
                    </div>
                    <textarea
                      value={preRequestScript}
                      onChange={(e) => setPreRequestScript(e.target.value)}
                      placeholder='// Runs before sending request&#10;// pm.environment.set("key", "value");'
                      className="flex-1 resize-none rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3 font-mono text-xs text-[#50514F] focus:border-[#247BA0] focus:bg-white focus:outline-none"
                    />
                  </div>

                  {/* After Response Script */}
                  <div className="flex min-h-[140px] flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[#50514F]">
                        After Response Script
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            setTestScript((s) =>
                              `${s}\npm.test("Status is 200", () => {\n  pm.response.to.have.status(200);\n});`.trim()
                            )
                          }
                        >
                          + Status 200
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            setTestScript((s) =>
                              `${s}\nconst json = pm.response.json();\nif (json.token) pm.environment.set("token", json.token);`.trim()
                            )
                          }
                        >
                          + Save Token
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            setTestScript((s) =>
                              `${s}\npm.test("Has data", () => {\n  const json = pm.response.json();\n  pm.expect(json).to.be.an("object");\n});`.trim()
                            )
                          }
                        >
                          + Assert JSON
                        </Button>
                      </div>
                    </div>
                    <textarea
                      value={testScript}
                      onChange={(e) => setTestScript(e.target.value)}
                      placeholder='// Runs after receiving response&#10;pm.test("Status is 200", () => { pm.response.to.have.status(200); });'
                      className="flex-1 resize-none rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3 font-mono text-xs text-[#50514F] focus:border-[#247BA0] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Response Viewer */}
          <ResizeHandle
            containerRef={reqRespSplitRef}
            direction="vertical"
            minPct={22}
            maxPct={78}
            breakpoint="md"
            onResize={setRequestHeightPct}
          />
          <div
            data-tour="http-response-pane"
            className="flex min-h-[140px] flex-1 flex-col overflow-hidden bg-[#FCFBF9]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE6] bg-white px-5 py-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    ['body', 'Response Body'],
                    ['headers', `Headers (${response ? Object.keys(response.headers).length : 0})`],
                    ['tests', `Tests (${passedCount}/${testResults.length})`],
                    ['console', `Console (${consoleLogs.length})`],
                  ] as [RespTab, string][]
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setRespTab(tabId)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      respTab === tabId
                        ? 'bg-[#247BA0]/12 text-[#247BA0]'
                        : 'text-[#50514F]/70 hover:bg-[#F5F5F4]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {response && (
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span
                      className={`rounded px-2 py-0.5 font-semibold ${
                        response.ok && response.status < 400
                          ? 'bg-[#70C1B3]/20 text-[#265C53]'
                          : 'bg-[#F25F5C]/15 text-[#B8322F]'
                      }`}
                    >
                      {response.ok ? `${response.status} ${response.statusText}` : 'ERROR'}
                    </span>
                    <span className="text-[#50514F]/70">{response.durationMs}ms</span>
                    <span className="text-[#50514F]/70">{formatBytes(response.sizeBytes)}</span>
                  </div>

                  {response.ok && (
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => setSaveMockOpen(true)}
                      title="Save this response as a local mock endpoint & rule"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" /> Save as Mock Example
                    </Button>
                  )}
                </div>
              )}
            </div>

            {scriptError && (
              <div className="border-b border-[#F25F5C]/30 bg-[#F25F5C]/10 px-5 py-2 font-mono text-xs text-[#B8322F]">
                {scriptError}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4">
              {!response ? (
                <div className="flex h-full flex-col items-center justify-center text-center text-xs text-[#50514F]/60">
                  Enter a URL and click <strong>Send</strong> (or press Cmd/Ctrl+Enter) to hit an HTTP endpoint.
                </div>
              ) : !response.ok ? (
                <div className="rounded-xl border border-[#F25F5C]/30 bg-[#F25F5C]/8 p-4 font-mono text-xs text-[#B8322F]">
                  {response.error || 'Request failed'}
                </div>
              ) : respTab === 'body' ? (
                <div className="flex h-full flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative flex-1 max-w-xs">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#50514F]/45" />
                      <input
                        type="text"
                        value={respSearch}
                        onChange={(e) => setRespSearch(e.target.value)}
                        placeholder="Search in response..."
                        className="w-full rounded-lg border border-[#E2DFD7] bg-white py-1 pl-7 pr-2.5 text-xs text-[#50514F] placeholder:text-[#50514F]/45 focus:border-[#247BA0] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => setPrettyBody((p) => !p)}
                      >
                        {prettyBody ? 'Raw' : 'Pretty JSON'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          navigator.clipboard.writeText(formattedResponseBody);
                          setCopiedResp(true);
                          setTimeout(() => setCopiedResp(false), 1500);
                        }}
                      >
                        {copiedResp ? (
                          <Check className="h-3 w-3 text-[#70C1B3]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedResp ? 'Copied' : 'Copy'}
                      </Button>
                    </div>
                  </div>
                  <JsonCodeViewer
                    value={response.body}
                    pretty={prettyBody}
                    searchQuery={respSearch}
                    emptyText="(empty response)"
                    className="flex-1"
                  />
                </div>
              ) : respTab === 'headers' ? (
                <JsonCodeViewer
                  value={JSON.stringify(response.headers, null, 2)}
                  pretty
                  emptyText="{}"
                  className="h-full"
                />
              ) : respTab === 'tests' ? (
                testResults.length === 0 ? (
                  <p className="text-xs text-[#50514F]/60">No pm.test() assertions ran.</p>
                ) : (
                  <div className="space-y-2">
                    {testResults.map((t, i) => (
                      <div
                        key={i}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                          t.passed
                            ? 'border-[#70C1B3]/40 bg-[#70C1B3]/10 text-[#265C53]'
                            : 'border-[#F25F5C]/40 bg-[#F25F5C]/10 text-[#B8322F]'
                        }`}
                      >
                        {t.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <div>
                          <div className="font-medium">{t.name}</div>
                          {t.error && <div className="mt-0.5 font-mono text-[11px]">{t.error}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div className="space-y-1 rounded-xl border border-[#E7E5E0] bg-white p-3 font-mono text-xs text-[#50514F]">
                  {consoleLogs.length === 0 ? (
                    <span className="text-[#50514F]/55">No console output.</span>
                  ) : (
                    consoleLogs.map((line, idx) => <div key={idx}>{line}</div>)
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <EnvironmentModal
        open={envModalOpen}
        environments={environments}
        onClose={() => setEnvModalOpen(false)}
        onCreate={async (data) => {
          const created = await api.createEnvironment(projectId, data);
          setEnvironments((prev) =>
            prev.map((e) => ({ ...e, isActive: data.isActive ? false : e.isActive })).concat(created)
          );
        }}
        onUpdate={async (id, data) => {
          const updated = await api.updateEnvironment(id, data);
          setEnvironments((prev) =>
            prev.map((e) =>
              e.id === updated.id
                ? updated
                : data.isActive
                  ? { ...e, isActive: false }
                  : e
            )
          );
        }}
        onDelete={async (id) => {
          await api.deleteEnvironment(id);
          setEnvironments((prev) => prev.filter((e) => e.id !== id));
        }}
      />

      {response && (
        <SaveMockExampleModal
          open={saveMockOpen}
          initialMethod={mockCompatibleMethod}
          initialPath={extractPathFromRawUrl(interpolateVariables(url, envVarsMap))}
          initialStatus={response.status}
          onClose={() => setSaveMockOpen(false)}
          onSave={async ({ method: mockMethod, path, endpointName, ruleName, isDefault }) => {
            await onSaveAsMock({
              method: mockMethod,
              path,
              endpointName,
              ruleName,
              isDefault,
              statusCode: response.status,
              responseHeaders: response.headers,
              responseBody: response.body,
            });
            setSavedMockToast(`Saved to mock: ${mockMethod} ${path}`);
            setTimeout(() => setSavedMockToast(null), 3500);
          }}
        />
      )}
      <LoadingOverlay visible={savingReq} label="Saving HTTP request..." />
    </div>
  );
}

function KeyValueEditor({
  rows,
  envVars,
  onChange,
  keyPlaceholder,
}: {
  rows: KeyValueItem[];
  envVars: Record<string, string>;
  onChange: (next: KeyValueItem[]) => void;
  keyPlaceholder: string;
}) {
  return (
    <div className="space-y-1.5">
      {rows.map((row, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={row.enabled}
            onChange={(e) =>
              onChange(
                rows.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
              )
            }
            className="h-3.5 w-3.5 rounded accent-[#247BA0]"
          />
          <Input
            value={row.key}
            onChange={(e) =>
              onChange(rows.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)))
            }
            placeholder={keyPlaceholder}
            className="flex-1 font-mono text-xs"
          />
          <EnvInput
            value={row.value}
            envVars={envVars}
            onChange={(e) =>
              onChange(
                rows.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
              )
            }
            placeholder="Value"
            wrapperClassName="flex-[1.5]"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onChange(rows.filter((_, i) => i !== idx))}
          >
            <Trash2 className="h-3.5 w-3.5 text-[#F25F5C]" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        size="xs"
        onClick={() => onChange([...rows, { key: '', value: '', enabled: true }])}
      >
        <Plus className="h-3 w-3" /> Add Row
      </Button>
    </div>
  );
}
