import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from './api';
import { ConfirmModal } from './components/ConfirmModal';
import { EndpointHeader } from './components/EndpointHeader';
import { EndpointModal } from './components/EndpointModal';
import { EndpointsSidebar } from './components/EndpointsSidebar';
import { ExportJsonModal } from './components/ExportJsonModal';
import { HttpClientPanel } from './components/HttpClientPanel';
import { ImportPostmanModal } from './components/ImportPostmanModal';
import { LiveLogsPanel } from './components/LiveLogsPanel';
import { InteractiveTour } from './components/InteractiveTour';
import { Navbar } from './components/Navbar';
import { ProjectModal } from './components/ProjectModal';
import { RuleEditor } from './components/RuleEditor';
import { RulesList } from './components/RulesList';
import { SettingsModal } from './components/SettingsModal';
import { ShareLanModal } from './components/ShareLanModal';
import { TryItModal } from './components/TryItModal';
import { Button } from './components/ui/Button';
import { LoadingOverlay } from './components/ui/LoadingOverlay';
import { ResizeHandle } from './components/ui/ResizeHandle';
import type { Endpoint, HttpMethod, Project, RequestLog, ResponseRule } from './types';
import {
  exportHttpRequestsToPostman,
  exportMockEndpointsToPostman,
} from './utils/postman';

interface AppProps {
  userId?: string;
  userSlot?: ReactNode;
  authNotice?: string;
}

export function App({ userId, userSlot, authNotice }: AppProps = {}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [activeEndpointId, setActiveEndpointId] = useState<string>('');
  const [rules, setRules] = useState<ResponseRule[]>([]);
  const [activeRuleId, setActiveRuleId] = useState<string>('');
  const [logs, setLogs] = useState<RequestLog[]>([]);
  const [httpLogs, setHttpLogs] = useState<RequestLog[]>([]);

  const [workspaceMode, setWorkspaceMode] = useState<'mock' | 'http'>('mock');
  const [mainTab, setMainTab] = useState<'endpoints' | 'logs'>('endpoints');
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('mockshare_theme') === 'dark' ? 'dark' : 'light'
  );
  const [endpointsWidthPct, setEndpointsWidthPct] = useState(24);
  const [rulesWidthPct, setRulesWidthPct] = useState(34);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const mainSplitRef = useRef<HTMLDivElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [endpointModalOpen, setEndpointModalOpen] = useState(false);
  const [editingEndpoint, setEditingEndpoint] = useState<Endpoint | null>(null);
  const [defaultEndpointFolder, setDefaultEndpointFolder] = useState('');
  const [confirmDeactivateEp, setConfirmDeactivateEp] = useState<Endpoint | null>(null);
  const [confirmDeleteEp, setConfirmDeleteEp] = useState<Endpoint | null>(null);
  const [confirmDeleteRule, setConfirmDeleteRule] = useState<ResponseRule | null>(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<Project | null>(null);
  const [tryItOpen, setTryItOpen] = useState(false);
  const [importPostmanOpen, setImportPostmanOpen] = useState(false);
  const [httpImportOpen, setHttpImportOpen] = useState(false);
  const [exportJsonState, setExportJsonState] = useState<{
    filename: string;
    data: unknown;
  } | null>(null);
  const [httpRefreshKey, setHttpRefreshKey] = useState(0);
  const [menuImportOpen, setMenuImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareLanOpen, setShareLanOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [autoSaving, setAutoSaving] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const pendingDraftRef = useRef<{ ruleId: string; patch: Partial<ResponseRule> } | null>(null);

  const guideStorageKey = `mockshare_guide_seen_${userId || 'local'}`;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('mockshare_theme', theme);
  }, [theme]);

  useEffect(() => {
    const onMenuImport = () => setMenuImportOpen(true);
    window.addEventListener('mockshare:open-import', onMenuImport);
    return () => window.removeEventListener('mockshare:open-import', onMenuImport);
  }, []);

  const startTour = () => {
    setMainTab('endpoints');
    setGuideOpen(true);
  };

  useEffect(() => {
    if (!initialLoaded) return;
    let cancelled = false;
    (async () => {
      try {
        if (localStorage.getItem(guideStorageKey)) return;
        const settings = await api.getSettings();
        if (!cancelled && !settings.guideSeen) {
          setMainTab('endpoints');
          setGuideOpen(true);
        }
      } catch {
        // Ignore storage/network errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [guideStorageKey, initialLoaded]);

  const handleCloseGuide = () => {
    setGuideOpen(false);
    try {
      localStorage.setItem(guideStorageKey, '1');
    } catch {
      // Ignore storage errors
    }
    api.updateSettings({ guideSeen: true }).catch(() => {});
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const activeEndpoint = endpoints.find((e) => e.id === activeEndpointId) ?? null;
  const activeRule = rules.find((r) => r.id === activeRuleId) ?? null;

  const loadProjects = useCallback(async () => {
    const list = await api.listProjects();
    setProjects(list);
    setActiveProjectId((prev) => {
      if (prev && list.some((p) => p.id === prev)) return prev;
      return list[0]?.id ?? '';
    });
    if (list.length === 0) {
      setInitialLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const loadProjectData = useCallback(async (projectId: string) => {
    if (!projectId) {
      setEndpoints([]);
      setFolders([]);
      setLogs([]);
      setHttpLogs([]);
      return;
    }
    const [eps, folderList, mockLogList, httpLogList] = await Promise.all([
      api.listEndpoints(projectId),
      api.listFolders(projectId),
      api.listLogs(projectId, 100, 'mock'),
      api.listLogs(projectId, 100, 'http_client'),
    ]);
    setEndpoints(eps);
    setFolders(folderList);
    setLogs(mockLogList);
    setHttpLogs(httpLogList);
    setActiveEndpointId((prev) => {
      if (prev && eps.some((e) => e.id === prev)) return prev;
      return eps[0]?.id ?? '';
    });
    if (eps.length === 0) {
      setInitialLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadProjectData(activeProjectId);
  }, [activeProjectId, loadProjectData]);

  const loadRules = useCallback(async (endpointId: string) => {
    if (!endpointId) {
      setRules([]);
      setActiveRuleId('');
      return;
    }
    const list = await api.listRules(endpointId);
    setRules(list);
    setActiveRuleId((prev) => {
      if (prev && list.some((r) => r.id === prev)) return prev;
      return list[0]?.id ?? '';
    });
    setInitialLoaded(true);
  }, []);

  useEffect(() => {
    loadRules(activeEndpointId);
  }, [activeEndpointId, loadRules]);

  const shareableBaseUrl = activeProject
    ? `${window.location.origin}/m/${activeProject.slug}`
    : '';

  const copyShareUrl = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleSaveProject = async (data: {
    name: string;
    slug: string;
    description: string;
    passthroughUrl: string;
  }) => {
    if (editingProject) {
      await api.updateProject(editingProject.id, data);
      await loadProjects();
    } else {
      const created = await api.createProject(data);
      await loadProjects();
      setActiveProjectId(created.id);
    }
  };

  const handleDeleteProject = () => {
    if (!activeProject) return;
    setConfirmDeleteProject(activeProject);
  };

  const handleSaveEndpoint = async (data: {
    folder: string;
    method: HttpMethod;
    path: string;
    name: string;
  }) => {
    if (!activeProject) return;
    if (editingEndpoint) {
      await api.updateEndpoint(editingEndpoint.id, data);
      await loadProjectData(activeProject.id);
    } else {
      const created = await api.createEndpoint(activeProject.id, data);
      await loadProjectData(activeProject.id);
      setActiveEndpointId(created.id);
    }
  };

  const existingFolders = Array.from(
    new Set([
      ...folders,
      ...endpoints.map((e) => e.folder.trim()).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b));

  const handleCreateFolder = async (name: string) => {
    if (!activeProjectId) return;
    await api.createFolder(activeProjectId, name);
    await loadProjectData(activeProjectId);
  };

  const handleToggleEndpoint = async (ep: Endpoint) => {
    if (ep.enabled) {
      setConfirmDeactivateEp(ep);
      return;
    }
    await api.updateEndpoint(ep.id, { enabled: true });
    await loadProjectData(activeProjectId);
  };

  const handleTogglePassthrough = async (ep: Endpoint) => {
    const next = !ep.passthrough;
    await api.updateEndpoint(ep.id, { passthrough: next });
    await loadProjectData(activeProjectId);
    if (next && activeProject && !activeProject.passthroughUrl) {
      const settings = await api.getSettings().catch(() => null);
      if (!settings?.defaultPassthroughUrl) {
        setEditingProject(activeProject);
        setProjectModalOpen(true);
      }
    }
  };

  const handleDeleteEndpoint = (ep: Endpoint) => {
    setConfirmDeleteEp(ep);
  };

  const handleMoveEndpointToFolder = async (endpointId: string, folder: string) => {
    const ep = endpoints.find((item) => item.id === endpointId);
    if (!ep || ep.folder === folder) return;
    await api.updateEndpoint(endpointId, { folder });
    await loadProjectData(activeProjectId);
  };

  const handleReorderEndpoints = async (
    items: { id: string; folder: string; position: number }[]
  ) => {
    if (!activeProjectId) return;
    const itemMap = new Map(items.map((item) => [item.id, item]));
    setEndpoints((prev) =>
      [...prev]
        .map((ep) => {
          const updated = itemMap.get(ep.id);
          return updated ? { ...ep, folder: updated.folder, position: updated.position } : ep;
        })
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    );
    await api.reorderEndpoints(activeProjectId, items);
  };

  const handleRenameFolder = async (oldName: string, newName: string) => {
    if (!activeProjectId || oldName === newName) return;
    await api.renameFolder(activeProjectId, oldName, newName);
    await loadProjectData(activeProjectId);
  };

  const handleDeleteFolder = async (folderName: string) => {
    if (!activeProjectId) return;
    const activeEp = endpoints.find((e) => e.id === activeEndpointId);
    await api.deleteFolder(activeProjectId, folderName);
    if (
      activeEp &&
      (activeEp.folder === folderName || activeEp.folder.startsWith(`${folderName}/`))
    ) {
      setActiveEndpointId('');
    }
    await loadProjectData(activeProjectId);
  };

  const handleAddRule = async () => {
    if (!activeEndpoint) return;
    const created = await api.createRule(activeEndpoint.id, {
      name: `Response Rule ${rules.length + 1}`,
      statusCode: 200,
      responseHeaders: { 'Content-Type': 'application/json' },
      responseBody: JSON.stringify({ message: 'Custom conditional response' }, null, 2),
      delayEnabled: false,
      delayMs: 0,
    });
    await loadRules(activeEndpoint.id);
    setActiveRuleId(created.id);
  };

  const handleDraftChange = useCallback(
    (ruleId: string, patch: Partial<ResponseRule> | null) => {
      pendingDraftRef.current = patch ? { ruleId, patch } : null;
    },
    []
  );

  const handleOpenTestRequest = async () => {
    const draft = pendingDraftRef.current;
    if (draft && draft.ruleId === activeRuleId) {
      setAutoSaving(true);
      try {
        await api.updateRule(draft.ruleId, draft.patch);
        pendingDraftRef.current = null;
        await loadRules(activeEndpointId);
      } finally {
        setAutoSaving(false);
      }
    }
    setTryItOpen(true);
  };

  const handleSaveRule = async (ruleId: string, patch: Partial<ResponseRule>) => {
    await api.updateRule(ruleId, patch);
    pendingDraftRef.current = null;
    await loadRules(activeEndpointId);
  };

  const handleDeleteRule = (ruleId: string) => {
    const rule = rules.find((r) => r.id === ruleId);
    if (rule) setConfirmDeleteRule(rule);
  };

  return (
    <div className="flex h-screen flex-col bg-[#F5F5F4] text-[#50514F]">
      <Navbar
        projects={projects}
        activeProject={activeProject}
        activeProjectId={activeProjectId}
        mainTab={mainTab}
        workspaceMode={workspaceMode}
        logsCount={workspaceMode === 'http' ? httpLogs.length : logs.length}
        copiedUrl={copiedUrl}
        shareableBaseUrl={shareableBaseUrl}
        onSelectProject={setActiveProjectId}
        onNewProject={() => {
          setEditingProject(null);
          setProjectModalOpen(true);
        }}
        onEditProject={() => {
          if (!activeProject) return;
          setEditingProject(activeProject);
          setProjectModalOpen(true);
        }}
        onDeleteProject={handleDeleteProject}
        onCopyUrl={() => copyShareUrl(shareableBaseUrl)}
        onTabChange={(tab) => {
          setMainTab(tab);
          if (tab === 'logs' && activeProjectId) {
            const source = workspaceMode === 'http' ? 'http_client' : 'mock';
            api.listLogs(activeProjectId, 100, source).then((list) => {
              if (source === 'http_client') setHttpLogs(list);
              else setLogs(list);
            }).catch(() => {});
          }
        }}
        onWorkspaceModeChange={setWorkspaceMode}
        onImportHttpPostman={() => setHttpImportOpen(true)}
        onExportHttpPostman={async () => {
          if (!activeProject) return;
          const list = await api.listHttpRequests(activeProject.id);
          if (list.length === 0) return;
          const collection = exportHttpRequestsToPostman({
            projectName: activeProject.name,
            projectId: activeProject.id,
            requests: list,
          });
          setExportJsonState({
            filename: `${activeProject.slug}-http-client.postman_collection.json`,
            data: collection,
          });
        }}
        onOpenShareLan={() => setShareLanOpen(true)}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onOpenGuide={startTour}
        onOpenSettings={() => setSettingsOpen(true)}
        userSlot={userSlot}
      />

      {authNotice && (
        <div className="border-b border-[#FFE066] bg-[#FFE066]/30 px-5 py-1.5 text-center text-[11px] font-medium text-[#6E590B]">
          {authNotice}
        </div>
      )}

      {!activeProject ? (
        <main className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <p className="text-sm text-[#78716C]">No mock project selected.</p>
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              setEditingProject(null);
              setProjectModalOpen(true);
            }}
            className="mt-3"
          >
            Create Your First Mock Project
          </Button>
        </main>
      ) : mainTab === 'logs' ? (
        <main className="flex-1 overflow-hidden">
          <LiveLogsPanel
            key={`${activeProject.id}-${workspaceMode}`}
            projectId={activeProject.id}
            source={workspaceMode === 'http' ? 'http_client' : 'mock'}
            initialLogs={workspaceMode === 'http' ? httpLogs : logs}
            onClearLogs={async () => {
              const source = workspaceMode === 'http' ? 'http_client' : 'mock';
              await api.clearLogs(activeProject.id, source);
              if (source === 'http_client') setHttpLogs([]);
              else setLogs([]);
            }}
          />
        </main>
      ) : workspaceMode === 'http' ? (
        <main className="flex flex-1 overflow-hidden">
          <HttpClientPanel
            projectId={activeProjectId}
            refreshKey={httpRefreshKey}
            onSaveAsMock={async ({
              method,
              path,
              endpointName,
              ruleName,
              isDefault,
              statusCode,
              responseHeaders,
              responseBody,
            }) => {
              if (!activeProjectId) return;
              const normPath = path.startsWith('/') ? path : `/${path}`;
              let targetEp = endpoints.find(
                (ep) => ep.method === method && ep.path === normPath
              );
              if (!targetEp) {
                targetEp = await api.createEndpoint(activeProjectId, {
                  method,
                  path: normPath,
                  name: endpointName,
                  enabled: true,
                });
              }
              const cleanHeaders: Record<string, string> = {};
              for (const [k, v] of Object.entries(responseHeaders)) {
                const lower = k.toLowerCase();
                if (
                  lower === 'content-length' ||
                  lower === 'transfer-encoding' ||
                  lower === 'content-encoding' ||
                  lower === 'connection'
                ) {
                  continue;
                }
                cleanHeaders[k] = v;
              }
              if (Object.keys(cleanHeaders).length === 0) {
                cleanHeaders['Content-Type'] = 'application/json';
              }
              await api.createRule(targetEp.id, {
                name: ruleName,
                statusCode,
                responseHeaders: cleanHeaders,
                responseBody,
                isDefault,
              });
              await loadProjectData(activeProjectId);
              setActiveEndpointId(targetEp.id);
              await loadRules(targetEp.id);
            }}
          />
        </main>
      ) : (
        <main
          ref={mainSplitRef}
          className="flex flex-1 flex-col overflow-hidden md:flex-row"
        >
          <div
            style={{ '--endpoints-width': `${endpointsWidthPct}%` } as React.CSSProperties}
            className="max-h-64 shrink-0 overflow-hidden md:max-h-none md:w-[var(--endpoints-width)]"
          >
            <EndpointsSidebar
              endpoints={endpoints}
              folders={existingFolders}
              activeEndpointId={activeEndpointId}
              shareableBaseUrl={shareableBaseUrl}
              onSelect={setActiveEndpointId}
              onAdd={(folder = '') => {
                setEditingEndpoint(null);
                setDefaultEndpointFolder(folder);
                setEndpointModalOpen(true);
              }}
              onImportPostman={() => setImportPostmanOpen(true)}
              onExportPostman={async () => {
                if (!activeProject || endpoints.length === 0) return;
                const rulesEntries = await Promise.all(
                  endpoints.map(async (ep) => [ep.id, await api.listRules(ep.id)] as const)
                );
                const rulesByEndpoint = Object.fromEntries(rulesEntries);
                const collection = exportMockEndpointsToPostman({
                  project: activeProject,
                  baseUrl: shareableBaseUrl,
                  endpoints,
                  rulesByEndpoint,
                });
                setExportJsonState({
                  filename: `${activeProject.slug}-mockshare.postman_collection.json`,
                  data: collection,
                });
              }}
              onEdit={(ep) => {
                setEditingEndpoint(ep);
                setDefaultEndpointFolder(ep.folder);
                setEndpointModalOpen(true);
              }}
              onDelete={handleDeleteEndpoint}
              onMoveToFolder={handleMoveEndpointToFolder}
              onReorderEndpoints={handleReorderEndpoints}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onDeleteFolder={handleDeleteFolder}
            />
          </div>

          <ResizeHandle
            containerRef={mainSplitRef}
            minPct={16}
            maxPct={45}
            breakpoint="md"
            onResize={setEndpointsWidthPct}
          />

          <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
            {!activeEndpoint ? (
              <div className="flex flex-1 items-center justify-center text-xs text-[#78716C]">
                Select or create an endpoint to configure its multiple response rules.
              </div>
            ) : (
              <div className="flex flex-1 flex-col overflow-hidden">
                <EndpointHeader
                  project={activeProject}
                  endpoint={activeEndpoint}
                  activeRule={activeRule}
                  shareableBaseUrl={shareableBaseUrl}
                  onToggleEnabled={() => handleToggleEndpoint(activeEndpoint)}
                  onTogglePassthrough={() => handleTogglePassthrough(activeEndpoint)}
                  onConfigureTargetUrl={() => {
                    setEditingProject(activeProject);
                    setProjectModalOpen(true);
                  }}
                  onTestRequest={handleOpenTestRequest}
                />

                {activeEndpoint.passthrough ? (
                  <div className="flex flex-1 flex-col items-center justify-center bg-[#FAF9F6] p-8 text-center">
                    <div className="max-w-md rounded-2xl border border-[#247BA0]/25 bg-white p-6 shadow-xs">
                      <span className="inline-block rounded-md bg-[#247BA0]/12 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#247BA0]">
                        Pass-through Active
                      </span>
                      <h3 className="mt-3 text-sm font-semibold text-[#50514F]">
                        Forwarding directly from client
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#50514F]/75">
                        All incoming request headers, query parameters, and body from the client
                        are forwarded as-is to the target URL below.
                      </p>
                      <div className="mt-4 rounded-lg border border-[#E0E1DF] bg-[#F5F5F4] px-3 py-2 font-mono text-xs text-[#247BA0] [overflow-wrap:anywhere]">
                        {activeProject.passthroughUrl
                          ? `${activeProject.passthroughUrl}${activeEndpoint.path}`
                          : 'Using Default Pass-through URL from Settings (or set Project Target URL)'}
                      </div>
                      <div className="mt-4 flex justify-center gap-2">
                        <Button
                          variant="softBlue"
                          size="sm"
                          onClick={() => {
                            setEditingProject(activeProject);
                            setProjectModalOpen(true);
                          }}
                        >
                          Configure Project URL
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setSettingsOpen(true)}
                        >
                          Default Settings
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    ref={splitContainerRef}
                    className="flex flex-1 flex-col overflow-hidden lg:flex-row"
                  >
                    <div
                      style={{ '--rules-width': `${rulesWidthPct}%` } as React.CSSProperties}
                      className="max-h-64 shrink-0 overflow-hidden lg:max-h-none lg:w-[var(--rules-width)]"
                    >
                      <RulesList
                        rules={rules}
                        activeRuleId={activeRuleId}
                        onSelect={setActiveRuleId}
                        onAdd={handleAddRule}
                      />
                    </div>

                    <ResizeHandle
                      containerRef={splitContainerRef}
                      minPct={22}
                      maxPct={60}
                      onResize={setRulesWidthPct}
                    />

                    <div className="min-w-0 flex-1 overflow-hidden">
                      {activeRule ? (
                        <RuleEditor
                          rule={activeRule}
                          onSave={handleSaveRule}
                          onDelete={handleDeleteRule}
                          onDraftChange={handleDraftChange}
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-[#78716C]">
                          Select a response rule to edit.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </main>
      )}

      <ProjectModal
        open={projectModalOpen}
        initial={editingProject}
        onClose={() => setProjectModalOpen(false)}
        onSave={handleSaveProject}
      />

      <EndpointModal
        open={endpointModalOpen}
        initial={editingEndpoint}
        defaultFolder={defaultEndpointFolder}
        existingFolders={existingFolders}
        onClose={() => setEndpointModalOpen(false)}
        onSave={handleSaveEndpoint}
        onCreateFolder={handleCreateFolder}
      />

      <TryItModal
        open={tryItOpen}
        project={activeProject}
        endpoint={activeEndpoint}
        onClose={() => setTryItOpen(false)}
      />

      <ConfirmModal
        open={Boolean(confirmDeleteProject)}
        title="Delete Project?"
        message={
          confirmDeleteProject
            ? `Project "${confirmDeleteProject.name}" (/m/${confirmDeleteProject.slug}) and all of its endpoints, rules, HTTP requests, and logs will be permanently deleted.`
            : ''
        }
        confirmLabel="Delete Project"
        cancelLabel="Cancel"
        onClose={() => setConfirmDeleteProject(null)}
        onConfirm={async () => {
          if (!confirmDeleteProject) return;
          await api.deleteProject(confirmDeleteProject.id);
          setActiveProjectId('');
          await loadProjects();
        }}
      />

      <ConfirmModal
        open={Boolean(confirmDeactivateEp)}
        title="Deactivate Endpoint?"
        message={
          confirmDeactivateEp
            ? `Endpoint "${confirmDeactivateEp.method} ${confirmDeactivateEp.path}" will become inactive and return 404 until reactivated.`
            : ''
        }
        confirmLabel="Deactivate"
        cancelLabel="Cancel"
        onClose={() => setConfirmDeactivateEp(null)}
        onConfirm={async () => {
          if (!confirmDeactivateEp) return;
          await api.updateEndpoint(confirmDeactivateEp.id, { enabled: false });
          await loadProjectData(activeProjectId);
        }}
      />

      <ConfirmModal
        open={Boolean(confirmDeleteEp)}
        title="Delete Endpoint?"
        message={
          confirmDeleteEp
            ? `Endpoint "${confirmDeleteEp.name || confirmDeleteEp.path}" (${confirmDeleteEp.method} ${confirmDeleteEp.path}) and all of its response rules will be permanently deleted.`
            : ''
        }
        confirmLabel="Delete Endpoint"
        cancelLabel="Cancel"
        onClose={() => setConfirmDeleteEp(null)}
        onConfirm={async () => {
          if (!confirmDeleteEp) return;
          await api.deleteEndpoint(confirmDeleteEp.id);
          if (activeEndpointId === confirmDeleteEp.id) setActiveEndpointId('');
          await loadProjectData(activeProjectId);
        }}
      />

      <ConfirmModal
        open={Boolean(confirmDeleteRule)}
        title="Delete Response Rule?"
        message={
          confirmDeleteRule
            ? `Response rule "${confirmDeleteRule.name}" (Status ${confirmDeleteRule.statusCode}) will be permanently deleted.`
            : ''
        }
        confirmLabel="Delete Rule"
        cancelLabel="Cancel"
        onClose={() => setConfirmDeleteRule(null)}
        onConfirm={async () => {
          if (!confirmDeleteRule) return;
          await api.deleteRule(confirmDeleteRule.id);
          if (activeRuleId === confirmDeleteRule.id) setActiveRuleId('');
          await loadRules(activeEndpointId);
        }}
      />
      <InteractiveTour open={guideOpen} mode={workspaceMode} onClose={handleCloseGuide} />
      <SettingsModal
        open={settingsOpen}
        activeProjectSlug={activeProject?.slug}
        onClose={() => setSettingsOpen(false)}
      />
      <ShareLanModal
        open={shareLanOpen}
        project={activeProject}
        onClose={() => setShareLanOpen(false)}
      />
      <ImportPostmanModal
        open={importPostmanOpen}
        activeProject={activeProject}
        onClose={() => setImportPostmanOpen(false)}
        onImport={async ({
          targetMode,
          newProjectName,
          newProjectSlug,
          newProjectDescription,
          endpoints: importedEndpoints,
        }) => {
          let targetProjectId = activeProjectId;
          if (targetMode === 'new' || !targetProjectId) {
            const createdProject = await api.createProject({
              name: newProjectName,
              slug: newProjectSlug,
              description: newProjectDescription,
            });
            targetProjectId = createdProject.id;
            await api.importEndpoints(targetProjectId, importedEndpoints);
            await loadProjects();
            setActiveProjectId(targetProjectId);
            await loadProjectData(targetProjectId);
          } else {
            await api.importEndpoints(targetProjectId, importedEndpoints);
            await loadProjectData(targetProjectId);
          }
        }}
      />
      <ImportPostmanModal
        mode="http"
        open={httpImportOpen}
        activeProject={activeProject}
        onClose={() => setHttpImportOpen(false)}
        onImport={async ({ endpoints: importedEndpoints }) => {
          if (!activeProjectId) return;
          for (const item of importedEndpoints) {
            const reqPayload = item.httpRequest ?? {
              folder: item.folder,
              name: item.name,
              method: item.method,
              url: item.path,
              params: [],
              headers: [],
              auth: { type: 'none' as const },
              bodyType: 'none' as const,
              body: '',
              preRequestScript: '',
              testScript: '',
            };
            await api.createHttpRequest(activeProjectId, reqPayload);
          }
          setHttpRefreshKey((k) => k + 1);
        }}
      />
      <ImportPostmanModal
        allowWorkspaceChoice
        mode={workspaceMode}
        open={menuImportOpen}
        activeProject={activeProject}
        onClose={() => setMenuImportOpen(false)}
        onImport={async ({
          destinationWorkspace,
          targetMode,
          newProjectName,
          newProjectSlug,
          newProjectDescription,
          endpoints: importedEndpoints,
        }) => {
          if (destinationWorkspace === 'http') {
            if (!activeProjectId) return;
            for (const item of importedEndpoints) {
              const reqPayload = item.httpRequest ?? {
                folder: item.folder,
                name: item.name,
                method: item.method,
                url: item.path,
                params: [],
                headers: [],
                auth: { type: 'none' as const },
                bodyType: 'none' as const,
                body: '',
                preRequestScript: '',
                testScript: '',
              };
              await api.createHttpRequest(activeProjectId, reqPayload);
            }
            setHttpRefreshKey((k) => k + 1);
            setWorkspaceMode('http');
            return;
          }

          let targetProjectId = activeProjectId;
          if (targetMode === 'new' || !targetProjectId) {
            const createdProject = await api.createProject({
              name: newProjectName,
              slug: newProjectSlug,
              description: newProjectDescription,
            });
            targetProjectId = createdProject.id;
            await api.importEndpoints(targetProjectId, importedEndpoints);
            await loadProjects();
            setActiveProjectId(targetProjectId);
            await loadProjectData(targetProjectId);
          } else {
            await api.importEndpoints(targetProjectId, importedEndpoints);
            await loadProjectData(targetProjectId);
          }
          setWorkspaceMode('mock');
        }}
      />
      <ExportJsonModal
        open={Boolean(exportJsonState)}
        defaultFilename={exportJsonState?.filename ?? 'export.json'}
        data={exportJsonState?.data ?? {}}
        onClose={() => setExportJsonState(null)}
      />

      <LoadingOverlay visible={autoSaving} label="Saving rule..." />
    </div>
  );
}

export default App;
