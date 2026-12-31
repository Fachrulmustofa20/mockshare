import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Folder,
  GripVertical,
  Loader2,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type {
  Environment,
  HttpAuthConfig,
  HttpBodyType,
  HttpExample,
  HttpExecuteResponse,
  HttpMethod,
  KeyValueItem,
  SavedHttpRequest,
  ScriptTestResult,
} from '../types';
import { buildCurlCommand, isCurlCommand, parseCurlCommand } from '../utils/curl';
import { executePmScript, interpolateVariables } from '../utils/pmScript';
import { EnvironmentModal } from './EnvironmentModal';
import { HttpRequestsSidebar } from './HttpRequestsSidebar';
import { MethodBadge } from './MethodBadge';
import { SaveMockExampleModal } from './SaveMockExampleModal';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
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

interface HttpOpenTab {
  tabId: string;
  requestId: string;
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
  reqTab: ReqTab;
  respTab: RespTab;
  selectedExampleId: string;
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
    name: '',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    auth: { type: 'none', token: '', username: '', password: '' },
    bodyType: 'none',
    body: '',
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
  const [openTabs, setOpenTabs] = useState<HttpOpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [tabContextMenu, setTabContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);
  const tabContextMenuRef = useRef<HTMLDivElement>(null);
  const [pendingClosePrompt, setPendingClosePrompt] = useState<
    | { kind: 'single'; tabId: string; tabName: string }
    | { kind: 'all'; dirtyCount: number }
    | null
  >(null);
  const [savingBeforeClose, setSavingBeforeClose] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState<string>('');

  const [folder, setFolder] = useState('');
  const [name, setName] = useState('');
  const [method, setMethod] = useState('GET');
  const [url, setUrl] = useState('');
  const [params, setParams] = useState<KeyValueItem[]>([]);
  const [headers, setHeaders] = useState<KeyValueItem[]>([]);
  const [auth, setAuth] = useState<HttpAuthConfig>({ type: 'none' });
  const [bodyType, setBodyType] = useState<HttpBodyType>('none');
  const [body, setBody] = useState('');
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
  const [examples, setExamples] = useState<HttpExample[]>([]);
  const [selectedExampleId, setSelectedExampleId] = useState<string>('');
  const [savingExample, setSavingExample] = useState(false);
  const [mockTargetExample, setMockTargetExample] = useState<HttpExample | null>(null);
  const [curlPanelOpen, setCurlPanelOpen] = useState(false);
  const [curlPanelWidthPx, setCurlPanelWidthPx] = useState(340);
  const [resizingCurl, setResizingCurl] = useState(false);
  const [curlResolveEnv, setCurlResolveEnv] = useState(true);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [savedMockToast, setSavedMockToast] = useState<string | null>(null);
  const [sidebarWidthPct, setSidebarWidthPct] = useState(22);
  const [requestHeightPct, setRequestHeightPct] = useState(50);
  const [requestWidthPct, setRequestWidthPct] = useState(50);
  const [splitLayout, setSplitLayout] = useState<'vertical' | 'horizontal'>('vertical');
  const [draggingRespPanel, setDraggingRespPanel] = useState(false);
  const [dragOverDock, setDragOverDock] = useState<'right' | 'bottom' | null>(null);

  const mainSplitRef = useRef<HTMLDivElement>(null);
  const reqRespSplitRef = useRef<HTMLDivElement>(null);

  const handleResponseHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, a, select, textarea')) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    let currentZone: 'right' | 'bottom' | null = null;
    const prevUserSelect = document.body.style.userSelect;

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      document.body.style.userSelect = prevUserSelect;
      setDraggingRespPanel(false);
      setDragOverDock(null);
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        active = true;
        document.body.style.userSelect = 'none';
        setDraggingRespPanel(true);
      }

      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const zoneEl = el?.closest('[data-resp-dock-zone]') as HTMLElement | null;
      const zone = (zoneEl?.dataset.respDockZone as 'right' | 'bottom' | undefined) ?? null;
      if (zone !== currentZone) {
        currentZone = zone;
        setDragOverDock(zone);
      }
    };

    const onPointerUp = () => {
      if (active && currentZone === 'right') {
        setSplitLayout('horizontal');
      } else if (active && currentZone === 'bottom') {
        setSplitLayout('vertical');
      }
      cleanup();
    };

    const onPointerCancel = () => {
      cleanup();
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  const buildTabFromRequest = (req: SavedHttpRequest, tabId?: string): HttpOpenTab => {
    const cached = tempResponseCache.get(getTempCacheKey(projectId, req.id));
    return {
      tabId: tabId ?? `req:${req.id}`,
      requestId: req.id,
      folder: req.folder || '',
      name: req.name,
      method: req.method || 'GET',
      url: req.url || '',
      params: req.params ?? [],
      headers: req.headers.length > 0 ? req.headers : [{ key: '', value: '', enabled: true }],
      auth: req.auth ?? { type: 'none' },
      bodyType: (req.bodyType as HttpBodyType) || 'none',
      body: req.body || '',
      preRequestScript: req.preRequestScript || '',
      testScript: req.testScript || '',
      reqTab: 'params',
      respTab: 'body',
      selectedExampleId: '',
      response: cached?.response ?? null,
      testResults: cached?.testResults ?? [],
      consoleLogs: cached?.consoleLogs ?? [],
      scriptError: cached?.scriptError ?? null,
    };
  };

  const buildDraftTab = (targetFolder = ''): HttpOpenTab => {
    const d = emptyDraft();
    const id = `draft:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return {
      tabId: id,
      requestId: '',
      folder: targetFolder,
      name: d.name,
      method: d.method,
      url: d.url,
      params: d.params,
      headers: d.headers,
      auth: d.auth,
      bodyType: d.bodyType,
      body: d.body,
      preRequestScript: d.preRequestScript,
      testScript: d.testScript,
      reqTab: 'params',
      respTab: 'body',
      selectedExampleId: '',
      response: null,
      testResults: [],
      consoleLogs: [],
      scriptError: null,
    };
  };

  const snapshotCurrentActiveTab = (tabs: HttpOpenTab[]): HttpOpenTab[] => {
    if (!activeTabId) return tabs;
    return tabs.map((t) =>
      t.tabId === activeTabId
        ? {
            ...t,
            requestId: activeRequestId,
            folder,
            name,
            method,
            url,
            params,
            headers,
            auth,
            bodyType,
            body,
            preRequestScript,
            testScript,
            reqTab,
            respTab,
            selectedExampleId,
            response,
            testResults,
            consoleLogs,
            scriptError,
          }
        : t
    );
  };

  const applyTabToState = (tab: HttpOpenTab) => {
    setActiveTabId(tab.tabId);
    setActiveRequestId(tab.requestId);
    if (projectId) {
      if (tab.requestId) tempLastRequestByProject.set(projectId, tab.requestId);
      else tempLastRequestByProject.delete(projectId);
    }
    setFolder(tab.folder);
    setName(tab.name);
    setMethod(tab.method);
    setUrl(tab.url);
    setParams(tab.params);
    setHeaders(tab.headers);
    setAuth(tab.auth);
    setBodyType(tab.bodyType);
    setBody(tab.body);
    setPreRequestScript(tab.preRequestScript);
    setTestScript(tab.testScript);
    setReqTab(tab.reqTab);
    setRespTab(tab.respTab);
    setSelectedExampleId(tab.selectedExampleId);
    setResponse(tab.response);
    setTestResults(tab.testResults);
    setConsoleLogs(tab.consoleLogs);
    setScriptError(tab.scriptError);
  };

  const switchToTab = (tabId: string) => {
    if (tabId === activeTabId) return;
    const synced = snapshotCurrentActiveTab(openTabs);
    const target = synced.find((t) => t.tabId === tabId);
    setOpenTabs(synced);
    if (target) applyTabToState(target);
  };

  const closeTab = (tabId: string) => {
    const synced = snapshotCurrentActiveTab(openTabs);
    const idx = synced.findIndex((t) => t.tabId === tabId);
    if (idx < 0) return;
    const nextTabs = synced.filter((t) => t.tabId !== tabId);
    setOpenTabs(nextTabs);
    if (tabId === activeTabId) {
      if (nextTabs.length === 0) {
        setActiveTabId('');
        setActiveRequestId('');
        setSelectedExampleId('');
        setResponse(null);
      } else {
        const nextTab = nextTabs[Math.min(idx, nextTabs.length - 1)];
        applyTabToState(nextTab);
      }
    }
  };

  useEffect(() => {
    if (!tabContextMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (tabContextMenuRef.current?.contains(e.target as Node)) return;
      setTabContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabContextMenu(null);
    };
    const onScroll = () => setTabContextMenu(null);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [tabContextMenu]);

  const forceCloseAllTabs = () => {
    setOpenTabs([]);
    setActiveTabId('');
    setActiveRequestId('');
    setSelectedExampleId('');
    setResponse(null);
  };

  const normalizeKv = (items: KeyValueItem[]) =>
    items
      .filter((i) => i.key.trim())
      .map((i) => ({ key: i.key.trim(), value: i.value, enabled: Boolean(i.enabled) }));

  const isTabDirty = (tab: HttpOpenTab): boolean => {
    if (tab.selectedExampleId) return false;
    if (!tab.requestId) {
      const d = emptyDraft();
      return (
        tab.folder !== '' ||
        tab.name !== d.name ||
        tab.method !== d.method ||
        tab.url !== d.url ||
        JSON.stringify(normalizeKv(tab.params)) !== JSON.stringify(normalizeKv(d.params)) ||
        JSON.stringify(normalizeKv(tab.headers)) !== JSON.stringify(normalizeKv(d.headers)) ||
        JSON.stringify(tab.auth) !== JSON.stringify(d.auth) ||
        tab.bodyType !== d.bodyType ||
        tab.body !== d.body ||
        tab.preRequestScript !== d.preRequestScript ||
        tab.testScript !== d.testScript
      );
    }
    const saved = savedRequests.find((r) => r.id === tab.requestId);
    if (!saved) return false;
    return (
      (tab.folder || '') !== (saved.folder || '') ||
      tab.name !== saved.name ||
      tab.method !== (saved.method || 'GET') ||
      tab.url !== (saved.url || '') ||
      JSON.stringify(normalizeKv(tab.params)) !== JSON.stringify(normalizeKv(saved.params ?? [])) ||
      JSON.stringify(normalizeKv(tab.headers)) !== JSON.stringify(normalizeKv(saved.headers ?? [])) ||
      JSON.stringify(tab.auth) !== JSON.stringify(saved.auth ?? { type: 'none' }) ||
      tab.bodyType !== ((saved.bodyType as HttpBodyType) || 'none') ||
      tab.body !== (saved.body || '') ||
      tab.preRequestScript !== (saved.preRequestScript || '') ||
      tab.testScript !== (saved.testScript || '')
    );
  };

  const saveTabToBackend = async (tab: HttpOpenTab) => {
    if (!projectId || tab.selectedExampleId) return;
    const payload = {
      folder: tab.folder,
      name: tab.name.trim() || `${tab.method} ${extractPathFromRawUrl(tab.url)}`,
      method: tab.method,
      url: tab.url,
      params: tab.params.filter((p) => p.key.trim()),
      headers: tab.headers.filter((h) => h.key.trim()),
      auth: tab.auth,
      bodyType: tab.bodyType,
      body: tab.body,
      preRequestScript: tab.preRequestScript,
      testScript: tab.testScript,
    };
    if (tab.requestId) {
      const updated = await api.updateHttpRequest(tab.requestId, payload);
      setSavedRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } else {
      const created = await api.createHttpRequest(projectId, payload);
      setSavedRequests((prev) => [...prev, created]);
    }
  };

  const requestCloseTab = (tabId: string) => {
    const synced = snapshotCurrentActiveTab(openTabs);
    const target = synced.find((t) => t.tabId === tabId);
    if (!target) return;
    if (!isTabDirty(target)) {
      closeTab(tabId);
      return;
    }
    setOpenTabs(synced);
    setPendingClosePrompt({
      kind: 'single',
      tabId,
      tabName: target.name || 'New HTTP Request',
    });
  };

  const requestCloseAllTabs = () => {
    const synced = snapshotCurrentActiveTab(openTabs);
    const dirtyTabs = synced.filter(isTabDirty);
    if (dirtyTabs.length === 0) {
      forceCloseAllTabs();
      return;
    }
    setOpenTabs(synced);
    setPendingClosePrompt({
      kind: 'all',
      dirtyCount: dirtyTabs.length,
    });
  };

  const loadWorkspace = async () => {
    if (!projectId) return;
    const [reqs, folderList, envs, exs] = await Promise.all([
      api.listHttpRequests(projectId),
      api.listHttpFolders(projectId),
      api.listEnvironments(projectId),
      api.listHttpExamples(projectId),
    ]);
    setSavedRequests(reqs);
    setFolders(folderList);
    setEnvironments(envs);
    setExamples(exs);
    if (reqs.length > 0 && openTabs.length === 0 && !activeTabId) {
      const rememberedId = tempLastRequestByProject.get(projectId);
      const target = (rememberedId ? reqs.find((r) => r.id === rememberedId) : null) ?? reqs[0];
      const initialTab = buildTabFromRequest(target);
      setOpenTabs([initialTab]);
      applyTabToState(initialTab);
    }
  };

  useEffect(() => {
    setOpenTabs([]);
    setActiveTabId('');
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
    const synced = snapshotCurrentActiveTab(openTabs);
    const existing = synced.find((t) => t.tabId === `req:${req.id}` || (t.requestId === req.id && !t.selectedExampleId));
    if (existing) {
      const cleaned = existing.selectedExampleId ? { ...existing, selectedExampleId: '' } : existing;
      setOpenTabs(synced.map((t) => (t.tabId === existing.tabId ? cleaned : t)));
      applyTabToState(cleaned);
      return;
    }
    const newTab = buildTabFromRequest(req);
    setOpenTabs([...synced, newTab]);
    applyTabToState(newTab);
  };

  const openExampleInTab = (ex: HttpExample) => {
    const synced = snapshotCurrentActiveTab(openTabs);
    const exTabId = `example:${ex.id}`;
    const existing = synced.find((t) => t.tabId === exTabId);
    if (existing) {
      setOpenTabs(synced);
      applyTabToState(existing);
      return;
    }
    const parentReq = savedRequests.find((r) => r.id === ex.httpRequestId);
    const headerEntries = Object.entries(ex.requestHeaders ?? {});
    const inferredBodyType: HttpBodyType = ex.requestBody
      ? /^\s*[{[]/.test(ex.requestBody)
        ? 'json'
        : 'raw'
      : 'none';
    const exTab: HttpOpenTab = {
      tabId: exTabId,
      requestId: '',
      folder: parentReq?.folder || '',
      name: parentReq ? `${parentReq.name} · ${ex.name}` : ex.name,
      method: ex.method || parentReq?.method || 'GET',
      url: ex.url || parentReq?.url || '',
      params: parentReq?.params ?? [],
      headers:
        headerEntries.length > 0
          ? headerEntries.map(([key, value]) => ({ key, value, enabled: true }))
          : [{ key: '', value: '', enabled: true }],
      auth: parentReq?.auth ?? { type: 'none' },
      bodyType: inferredBodyType,
      body: ex.requestBody || '',
      preRequestScript: parentReq?.preRequestScript || '',
      testScript: parentReq?.testScript || '',
      reqTab: 'body',
      respTab: 'body',
      selectedExampleId: ex.id,
      response: {
        ok: true,
        status: ex.statusCode,
        statusText: ex.statusText,
        headers: ex.responseHeaders ?? {},
        body: ex.responseBody ?? '',
        durationMs: 0,
        sizeBytes: new Blob([ex.responseBody ?? '']).size,
      },
      testResults: [],
      consoleLogs: [],
      scriptError: null,
    };
    setOpenTabs([...synced, exTab]);
    applyTabToState(exTab);
  };

  const resetToNewDraft = (targetFolder = '') => {
    const synced = snapshotCurrentActiveTab(openTabs);
    const draftTab = buildDraftTab(targetFolder);
    setOpenTabs([...synced, draftTab]);
    applyTabToState(draftTab);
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

  const handleSaveRequest = async (): Promise<string | null> => {
    if (!projectId) return null;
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
      let savedId = activeRequestId;
      if (activeRequestId) {
        const updated = await api.updateHttpRequest(activeRequestId, payload);
        setSavedRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.tabId === activeTabId
              ? { ...t, name: updated.name, method: updated.method, folder: updated.folder }
              : t
          )
        );
        savedId = updated.id;
      } else {
        const created = await api.createHttpRequest(projectId, payload);
        setSavedRequests((prev) => [...prev, created]);
        setActiveRequestId(created.id);
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.tabId === activeTabId
              ? {
                  ...t,
                  requestId: created.id,
                  name: created.name,
                  method: created.method,
                  folder: created.folder,
                }
              : t
          )
        );
        savedId = created.id;
      }
      if (folder && !folders.includes(folder)) {
        setFolders((prev) => [...prev, folder].sort((a, b) => a.localeCompare(b)));
      }
      setSavedMockToast('Saved request');
      setTimeout(() => setSavedMockToast(null), 2000);
      return savedId;
    } finally {
      setSavingReq(false);
    }
  };

  const handleSaveRequestRef = useRef(handleSaveRequest);
  handleSaveRequestRef.current = handleSaveRequest;
  const canSaveShortcutRef = useRef(false);
  canSaveShortcutRef.current = openTabs.length > 0 && !savingReq;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (canSaveShortcutRef.current) {
          void handleSaveRequestRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSend = async () => {
    setSending(true);
    setSelectedExampleId('');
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

  const activeExample = useMemo(
    () => examples.find((ex) => ex.id === selectedExampleId) ?? null,
    [examples, selectedExampleId]
  );

  const passedCount = testResults.filter((t) => t.passed).length;
  const mockCompatibleMethod: HttpMethod = (
    ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(
      mockTargetExample?.method ?? method
    )
      ? (mockTargetExample?.method ?? method)
      : 'ANY'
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
        examples={examples}
        folders={existingFolders}
        activeRequestId={activeRequestId}
        activeExampleId={selectedExampleId}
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
        onCreateExampleFromRequest={async (req) => {
          const useLive = activeRequestId === req.id && !selectedExampleId && response?.ok;
          const baseStatus = useLive && response ? response.status : 200;
          const baseStatusText = useLive && response ? response.statusText : 'OK';
          const baseName = `${baseStatus} ${baseStatusText || 'Response'}`.trim();
          const existingCount = examples.filter(
            (ex) =>
              ex.httpRequestId === req.id &&
              (ex.name === baseName || ex.name.startsWith(`${baseName} (`))
          ).length;
          const exampleName =
            existingCount > 0 ? `${baseName} (${existingCount + 1})` : baseName;
          const reqHeadersMap: Record<string, string> = {};
          for (const h of req.headers ?? []) {
            if (h.enabled && h.key.trim()) {
              reqHeadersMap[h.key.trim()] = interpolateVariables(h.value, envVarsMap);
            }
          }
          const created = await api.createHttpExample(req.id, {
            name: exampleName,
            method: req.method,
            url: interpolateVariables(req.url, envVarsMap),
            requestHeaders: reqHeadersMap,
            requestBody:
              req.bodyType === 'none' ? '' : interpolateVariables(req.body || '', envVarsMap),
            statusCode: baseStatus,
            statusText: baseStatusText,
            responseHeaders:
              useLive && response ? response.headers : { 'Content-Type': 'application/json' },
            responseBody:
              useLive && response ? response.body : JSON.stringify({ ok: true }, null, 2),
          });
          setExamples((prev) => [...prev, created]);
          openExampleInTab(created);
          setSavedMockToast(`Created example: ${created.name}`);
          setTimeout(() => setSavedMockToast(null), 3500);
        }}
        onRenameRequest={async (req, newName) => {
          const updated = await api.updateHttpRequest(req.id, { name: newName });
          setSavedRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          if (activeRequestId === req.id && !selectedExampleId) setName(updated.name);
          setOpenTabs((prev) =>
            prev.map((t) =>
              t.requestId === req.id && !t.selectedExampleId ? { ...t, name: updated.name } : t
            )
          );
        }}
        onSelectExample={openExampleInTab}
        onRenameExample={async (ex, newName) => {
          const updated = await api.updateHttpExample(ex.id, { name: newName });
          setExamples((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
          const parentReq = savedRequests.find((r) => r.id === ex.httpRequestId);
          const tabLabel = parentReq ? `${parentReq.name} · ${updated.name}` : updated.name;
          if (selectedExampleId === ex.id) setName(tabLabel);
          setOpenTabs((prev) =>
            prev.map((t) => (t.tabId === `example:${ex.id}` ? { ...t, name: tabLabel } : t))
          );
        }}
        onDeleteExample={async (ex) => {
          await api.deleteHttpExample(ex.id);
          setExamples((prev) => prev.filter((item) => item.id !== ex.id));
          if (openTabs.some((t) => t.tabId === `example:${ex.id}`)) {
            closeTab(`example:${ex.id}`);
          }
          if (selectedExampleId === ex.id) setSelectedExampleId('');
        }}
        onNewRequest={(targetFolder = '') => resetToNewDraft(targetFolder)}
        onDeleteRequest={async (req) => {
          await api.deleteHttpRequest(req.id);
          tempResponseCache.delete(getTempCacheKey(projectId, req.id));
          setSavedRequests((prev) => prev.filter((item) => item.id !== req.id));
          setExamples((prev) => prev.filter((ex) => ex.httpRequestId !== req.id));
          const removedTabs = openTabs.filter((t) => t.requestId === req.id);
          for (const t of removedTabs) {
            closeTab(t.tabId);
          }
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
          setOpenTabs((prev) =>
            prev.map((t) => (t.requestId === requestId ? { ...t, folder: targetFolder } : t))
          );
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
          const remapFolder = (f: string) =>
            f === oldName
              ? newName
              : f.startsWith(`${oldName}/`)
                ? `${newName}${f.slice(oldName.length)}`
                : f;
          setFolder((prev) => remapFolder(prev));
          setOpenTabs((prev) => prev.map((t) => ({ ...t, folder: remapFolder(t.folder) })));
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
        {/* Open Request Tabs Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[#E7E5E0] bg-[#F5F4F0] px-3 pt-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {openTabs.map((tab) => {
            const isActive = tab.tabId === activeTabId;
            const tabMethod = isActive ? method : tab.method;
            const tabName = (isActive ? name : tab.name) || 'New HTTP Request';
            return (
              <div
                key={tab.tabId}
                onClick={() => switchToTab(tab.tabId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const x = Math.min(e.clientX, window.innerWidth - 180);
                  const y = Math.min(e.clientY, window.innerHeight - 110);
                  setTabContextMenu({
                    tabId: tab.tabId,
                    x: Math.max(8, x),
                    y: Math.max(8, y),
                  });
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    requestCloseTab(tab.tabId);
                  }
                }}
                className={`group flex max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg border border-b-0 px-2.5 py-1.5 text-xs transition ${
                  isActive
                    ? 'border-[#E7E5E0] bg-white font-medium text-[#1C1917] shadow-[0_-1px_2px_rgba(0,0,0,0.02)]'
                    : 'border-transparent bg-transparent text-[#50514F]/70 hover:bg-[#ECEAE4]/70 hover:text-[#50514F]'
                }`}
                title={tabName}
              >
                <MethodBadge method={tabMethod} />
                <span className="truncate text-[11px]">{tabName}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestCloseTab(tab.tabId);
                  }}
                  aria-label={`Close ${tabName}`}
                  title="Close tab"
                  className={`ml-0.5 rounded p-0.5 transition ${
                    isActive
                      ? 'text-[#50514F]/55 hover:bg-[#F25F5C]/15 hover:text-[#F25F5C]'
                      : 'opacity-0 text-[#50514F]/55 hover:bg-[#F25F5C]/15 hover:text-[#F25F5C] group-hover:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => resetToNewDraft('')}
            title="New Request Tab"
            aria-label="New Request Tab"
            className="mb-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#50514F]/65 transition hover:bg-[#E7E5E0] hover:text-[#247BA0]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          </div>
          {openTabs.length > 0 && (
            <div className="mb-1 flex shrink-0 items-center">
              <Button
                variant={curlPanelOpen ? 'softBlue' : 'secondary'}
                size="xs"
                onClick={() => setCurlPanelOpen((p) => !p)}
                title="Toggle cURL side panel"
              >
                <Terminal className="h-3.5 w-3.5 text-[#247BA0]" />
                cURL
              </Button>
            </div>
          )}
        </div>

        {openTabs.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#FCFBF9] p-6 text-center">
            <p className="text-xs text-[#50514F]/65">
              No HTTP request tabs are open. Select a request from the sidebar or open a new tab.
            </p>
            <Button variant="primary" size="xs" onClick={() => resetToNewDraft('')}>
              <Plus className="h-3.5 w-3.5" /> New HTTP Request
            </Button>
          </div>
        ) : (
          <>
        {/* Top Request Name & URL Bar */}
        <div className="space-y-2.5 border-b border-[#EFECE6] bg-[#FAF9F6]/60 px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-0.5">
              <Folder className="mr-1 h-3.5 w-3.5 shrink-0 text-[#247BA0]" />
              <span className="max-w-[280px] truncate font-mono text-xs text-[#50514F]/65 select-none">
                {folder ? `/${folder}/` : '/'}
              </span>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Request name"
                className="min-w-[140px] max-w-sm flex-1 border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-[#1C1917] hover:border-[#E2DFD7] focus:border-[#247BA0] focus:bg-white"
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
        <div
          ref={reqRespSplitRef}
          className={`relative flex flex-1 flex-col overflow-hidden ${
            splitLayout === 'horizontal' ? 'md:flex-row' : ''
          }`}
        >
          {/* Request Tabs */}
          <div
            data-tour="http-request-tabs"
            style={
              {
                '--http-req-width': `${requestWidthPct}%`,
                '--http-req-height': `${requestHeightPct}%`,
              } as React.CSSProperties
            }
            className={`flex min-h-[160px] shrink-0 flex-col overflow-hidden ${
              splitLayout === 'horizontal'
                ? 'md:min-w-[260px] md:w-[var(--http-req-width)]'
                : 'md:h-[var(--http-req-height)]'
            }`}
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
                        <EnvInput
                          value={auth.username ?? ''}
                          envVars={envVarsMap}
                          onChange={(e) =>
                            setAuth((prev) => ({ ...prev, username: e.target.value }))
                          }
                          placeholder="{{username}}"
                          wrapperClassName="w-full"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                          Password
                        </label>
                        <EnvInput
                          value={auth.password ?? ''}
                          envVars={envVarsMap}
                          onChange={(e) =>
                            setAuth((prev) => ({ ...prev, password: e.target.value }))
                          }
                          placeholder="{{password}}"
                          wrapperClassName="w-full"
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
                      envVars={envVarsMap}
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
            direction={splitLayout === 'horizontal' ? 'horizontal' : 'vertical'}
            minPct={22}
            maxPct={78}
            breakpoint="md"
            onResize={splitLayout === 'horizontal' ? setRequestWidthPct : setRequestHeightPct}
          />
          <div
            data-tour="http-response-pane"
            className="flex min-h-[140px] min-w-0 flex-1 flex-col overflow-hidden bg-[#FCFBF9]"
          >
            <div
              onPointerDown={handleResponseHeaderPointerDown}
              title="Drag to dock Response panel on the right or bottom"
              className="flex cursor-grab select-none flex-wrap items-center justify-between gap-2 border-b border-[#EFECE6] bg-white px-4 py-2 active:cursor-grabbing"
            >
              <div className="flex items-center gap-1">
                <GripVertical className="mr-0.5 hidden h-3.5 w-3.5 shrink-0 text-[#50514F]/35 md:block" />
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

              <div className="flex items-center gap-2">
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

                    {response.ok && selectedExampleId && activeExample ? (
                      <Button
                        variant="primary"
                        size="xs"
                        onClick={() => setMockTargetExample(activeExample)}
                        title="Create a local Mock API Share endpoint & rule from this example"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" /> Save as Mock Example
                      </Button>
                    ) : response.ok ? (
                      <Button
                        variant="primary"
                        size="xs"
                        disabled={savingExample}
                        onClick={async () => {
                          if (!response || savingExample) return;
                          setSavingExample(true);
                          try {
                            let reqId = activeRequestId;
                            if (!reqId) {
                              reqId = (await handleSaveRequest()) ?? '';
                            }
                            if (!reqId) return;
                            const baseName = `${response.status} ${response.statusText || 'Response'}`.trim();
                            const existingCount = examples.filter(
                              (ex) =>
                                ex.httpRequestId === reqId &&
                                (ex.name === baseName || ex.name.startsWith(`${baseName} (`))
                            ).length;
                            const exampleName =
                              existingCount > 0 ? `${baseName} (${existingCount + 1})` : baseName;
                            const resolvedHeaders: Record<string, string> = {};
                            for (const h of headers) {
                              if (h.enabled && h.key.trim()) {
                                resolvedHeaders[h.key.trim()] = interpolateVariables(
                                  h.value,
                                  envVarsMap
                                );
                              }
                            }
                            const created = await api.createHttpExample(reqId, {
                              name: exampleName,
                              method,
                              url: interpolateVariables(url, envVarsMap),
                              requestHeaders: resolvedHeaders,
                              requestBody:
                                bodyType === 'none' ? '' : interpolateVariables(body, envVarsMap),
                              statusCode: response.status,
                              statusText: response.statusText,
                              responseHeaders: response.headers,
                              responseBody: response.body,
                            });
                            setExamples((prev) => [...prev, created]);
                            setSavedMockToast(`Saved example: ${created.name}`);
                            setTimeout(() => setSavedMockToast(null), 3500);
                          } finally {
                            setSavingExample(false);
                          }
                        }}
                        title="Save this request and response as a reusable Example"
                      >
                        {savingExample ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <BookmarkPlus className="h-3.5 w-3.5" />
                        )}
                        {savingExample ? 'Saving...' : 'Save as Example'}
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>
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

          {draggingRespPanel && (
            <>
              <div
                data-resp-dock-zone="right"
                className={`hidden md:flex absolute inset-y-2 right-2 z-40 w-1/3 items-center justify-center rounded-xl border-2 border-dashed transition ${
                  dragOverDock === 'right'
                    ? 'border-[#247BA0] bg-[#247BA0]/15 text-[#247BA0]'
                    : 'border-[#247BA0]/45 bg-white/80 text-[#50514F]/70'
                }`}
              >
                <span className="pointer-events-none rounded-lg bg-white/95 px-3 py-1.5 text-xs font-semibold shadow-sm">
                  Drop here to place on Right
                </span>
              </div>

              <div
                data-resp-dock-zone="bottom"
                className={`hidden md:flex absolute inset-x-2 bottom-2 z-40 h-28 items-center justify-center rounded-xl border-2 border-dashed transition ${
                  dragOverDock === 'bottom'
                    ? 'border-[#247BA0] bg-[#247BA0]/15 text-[#247BA0]'
                    : 'border-[#247BA0]/45 bg-white/80 text-[#50514F]/70'
                }`}
              >
                <span className="pointer-events-none rounded-lg bg-white/95 px-3 py-1.5 text-xs font-semibold shadow-sm">
                  Drop here to place at Bottom
                </span>
              </div>
            </>
          )}
        </div>
          </>
        )}
      </div>

      {curlPanelOpen && openTabs.length > 0 && (() => {
        const resolve = (s: string) =>
          curlResolveEnv ? interpolateVariables(s, envVarsMap) : s;
        const curlText = buildCurlCommand({
          method,
          url: resolve(url),
          params: params.map((p) => ({ ...p, key: resolve(p.key), value: resolve(p.value) })),
          headers: headers.map((h) => ({ ...h, key: resolve(h.key), value: resolve(h.value) })),
          auth:
            auth.type === 'bearer'
              ? { ...auth, token: resolve(auth.token ?? '') }
              : auth.type === 'basic'
                ? {
                    ...auth,
                    username: resolve(auth.username ?? ''),
                    password: resolve(auth.password ?? ''),
                  }
                : auth,
          bodyType,
          body: resolve(body),
        });
        return (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize cURL panel"
              onPointerDown={(e) => {
                e.preventDefault();
                const startX = e.clientX;
                const startWidth = curlPanelWidthPx;
                setResizingCurl(true);
                const prevCursor = document.body.style.cursor;
                const prevSelect = document.body.style.userSelect;
                document.body.style.cursor = 'col-resize';
                document.body.style.userSelect = 'none';

                const onMove = (ev: PointerEvent) => {
                  const nextWidth = startWidth + (startX - ev.clientX);
                  if (nextWidth < 160) {
                    setCurlPanelOpen(false);
                    setCurlPanelWidthPx(340);
                    cleanup();
                    return;
                  }
                  const maxW = Math.max(360, Math.floor((mainSplitRef.current?.clientWidth ?? 900) * 0.55));
                  setCurlPanelWidthPx(Math.min(maxW, nextWidth));
                };

                const cleanup = () => {
                  setResizingCurl(false);
                  document.body.style.cursor = prevCursor;
                  document.body.style.userSelect = prevSelect;
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', cleanup);
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', cleanup);
              }}
              className="group relative hidden shrink-0 cursor-col-resize select-none md:block"
            >
              <div
                className={`h-full w-px transition-colors ${
                  resizingCurl ? 'bg-[#247BA0]' : 'bg-[#E7E5E0] group-hover:bg-[#247BA0]'
                }`}
              />
              <div className="absolute inset-y-0 -left-1.5 w-3" />
            </div>

            <aside
              style={{ '--curl-panel-width': `${curlPanelWidthPx}px` } as React.CSSProperties}
              className="flex max-h-72 w-full shrink-0 flex-col overflow-hidden border-t border-[#E7E5E0] bg-[#FAF9F6] md:max-h-none md:w-[var(--curl-panel-width)] md:border-t-0"
            >
            <div className="flex items-center justify-between border-b border-[#EFECE6] bg-white px-3.5 py-2.5">
              <div className="flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-[#247BA0]" />
                <span className="text-xs font-semibold text-[#50514F]">cURL Snippet</span>
              </div>
              <button
                type="button"
                onClick={() => setCurlPanelOpen(false)}
                title="Close cURL panel"
                aria-label="Close cURL panel"
                className="rounded p-1 text-[#50514F]/60 transition hover:bg-[#F5F5F4] hover:text-[#50514F]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-[#EFECE6] px-3.5 py-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#50514F]/80">
                <input
                  type="checkbox"
                  checked={curlResolveEnv}
                  onChange={(e) => setCurlResolveEnv(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#247BA0]"
                />
                Resolve env vars
              </label>
              <Button
                type="button"
                variant="primary"
                size="xs"
                onClick={() => {
                  navigator.clipboard.writeText(curlText);
                  setCopiedCurl(true);
                  setTimeout(() => setCopiedCurl(false), 1800);
                }}
              >
                {copiedCurl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedCurl ? 'Copied!' : 'Copy'}
              </Button>
            </div>

            <div className="flex-1 overflow-auto p-3.5">
              <pre className="whitespace-pre-wrap break-all rounded-xl border border-[#E7E5E0] bg-white p-3 font-mono text-[11px] leading-relaxed text-[#1C1917]">
                {curlText}
              </pre>
            </div>
          </aside>
          </>
        );
      })()}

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

      {mockTargetExample && (
        <SaveMockExampleModal
          open={Boolean(mockTargetExample)}
          initialMethod={mockCompatibleMethod}
          initialPath={extractPathFromRawUrl(mockTargetExample.url)}
          initialStatus={mockTargetExample.statusCode}
          onClose={() => setMockTargetExample(null)}
          onSave={async ({ method: mockMethod, path, endpointName, ruleName, isDefault }) => {
            await onSaveAsMock({
              method: mockMethod,
              path,
              endpointName,
              ruleName,
              isDefault,
              statusCode: mockTargetExample.statusCode,
              responseHeaders: mockTargetExample.responseHeaders,
              responseBody: mockTargetExample.responseBody,
            });
            setSavedMockToast(`Saved to mock: ${mockMethod} ${path}`);
            setTimeout(() => setSavedMockToast(null), 3500);
          }}
        />
      )}
      <LoadingOverlay visible={savingReq} label="Saving HTTP request..." />

      {tabContextMenu && (
        <div
          ref={tabContextMenuRef}
          role="menu"
          style={{ left: tabContextMenu.x, top: tabContextMenu.y }}
          className="fixed z-[9999] min-w-[165px] rounded-xl border border-[#E7E5E0] bg-white p-1.5 shadow-[0_12px_32px_rgba(80,81,79,0.16)]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const { tabId } = tabContextMenu;
              setTabContextMenu(null);
              requestCloseTab(tabId);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
          >
            <X className="h-3.5 w-3.5 text-[#50514F]/75" />
            Delete
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setTabContextMenu(null);
              requestCloseAllTabs();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#C43C39] transition hover:bg-[#F25F5C]/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete All Tabs
          </button>
        </div>
      )}

      <ModalDialog
        open={Boolean(pendingClosePrompt)}
        onClose={() => {
          if (!savingBeforeClose) setPendingClosePrompt(null);
        }}
        title="Unsaved Changes"
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4 p-6">
          <p className="text-xs leading-relaxed text-[#50514F]/85">
            {pendingClosePrompt?.kind === 'single' ? (
              <>
                Tab <strong>&ldquo;{pendingClosePrompt.tabName}&rdquo;</strong> has unsaved
                changes. Do you want to save them before closing?
              </>
            ) : pendingClosePrompt?.kind === 'all' ? (
              <>
                You have <strong>{pendingClosePrompt.dirtyCount}</strong> tab(s) with unsaved
                changes. Do you want to save them before closing all tabs?
              </>
            ) : null}
          </p>
          <div className="flex flex-wrap justify-end gap-2 border-t border-[#EFECE6] pt-4">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={savingBeforeClose}
              onClick={() => setPendingClosePrompt(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={savingBeforeClose}
              onClick={() => {
                const prompt = pendingClosePrompt;
                setPendingClosePrompt(null);
                if (!prompt) return;
                if (prompt.kind === 'single') {
                  closeTab(prompt.tabId);
                } else {
                  forceCloseAllTabs();
                }
              }}
            >
              Don&apos;t Save
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={savingBeforeClose}
              onClick={async () => {
                const prompt = pendingClosePrompt;
                if (!prompt) return;
                setSavingBeforeClose(true);
                try {
                  const synced = snapshotCurrentActiveTab(openTabs);
                  if (prompt.kind === 'single') {
                    const target = synced.find((t) => t.tabId === prompt.tabId);
                    if (target) await saveTabToBackend(target);
                    setPendingClosePrompt(null);
                    closeTab(prompt.tabId);
                  } else {
                    for (const tab of synced) {
                      if (isTabDirty(tab)) {
                        await saveTabToBackend(tab);
                      }
                    }
                    setPendingClosePrompt(null);
                    forceCloseAllTabs();
                  }
                } finally {
                  setSavingBeforeClose(false);
                }
              }}
            >
              {savingBeforeClose ? 'Saving...' : 'Save & Close'}
            </Button>
          </div>
        </div>
      </ModalDialog>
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
          <EnvInput
            value={row.key}
            envVars={envVars}
            onChange={(e) =>
              onChange(rows.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)))
            }
            placeholder={keyPlaceholder}
            wrapperClassName="flex-1"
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
