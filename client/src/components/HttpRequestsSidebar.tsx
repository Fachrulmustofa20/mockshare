import {
  ChevronDown,
  ChevronRight,
  Edit3,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Environment, HttpExample, SavedHttpRequest } from '../types';
import { buildFolderTree, normalizeFolderPath, type FolderTreeNode } from '../utils/folderTree';
import { ConfirmModal } from './ConfirmModal';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Dropdown } from './ui/Dropdown';
import { Input } from './ui/Input';

interface HttpRequestsSidebarProps {
  requests: SavedHttpRequest[];
  examples?: HttpExample[];
  folders: string[];
  activeRequestId: string;
  activeExampleId?: string;
  environments: Environment[];
  activeEnvId: string;
  onSelectEnvironment: (envId: string) => Promise<void>;
  onOpenEnvModal: () => void;
  onSelectRequest: (req: SavedHttpRequest) => void;
  onSelectExample?: (example: HttpExample) => void;
  onDeleteExample?: (example: HttpExample) => Promise<void>;
  onNewRequest: (folder?: string) => void;
  onDeleteRequest: (req: SavedHttpRequest) => Promise<void>;
  onCreateFolder: (name: string) => Promise<void>;
  onMoveToFolder: (requestId: string, folder: string) => Promise<void>;
  onReorderRequests: (items: { id: string; folder: string; position: number }[]) => Promise<void>;
  onRenameFolder: (oldName: string, newName: string) => Promise<void>;
  onDeleteFolder: (folderName: string) => Promise<void>;
}

export function HttpRequestsSidebar({
  requests,
  examples = [],
  folders,
  activeRequestId,
  activeExampleId = '',
  environments,
  activeEnvId,
  onSelectEnvironment,
  onOpenEnvModal,
  onSelectRequest,
  onSelectExample,
  onDeleteExample,
  onNewRequest,
  onDeleteRequest,
  onCreateFolder,
  onMoveToFolder,
  onReorderRequests,
  onRenameFolder,
  onDeleteFolder,
}: HttpRequestsSidebarProps) {
  const [query, setQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [expandedExamples, setExpandedExamples] = useState<Record<string, boolean>>({});
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [draggingFolder, setDraggingFolder] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderParent, setNewFolderParent] = useState('');
  const [newFolderInput, setNewFolderInput] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameFolderInput, setRenameFolderInput] = useState('');
  const [renaming, setRenaming] = useState(false);

  const [deletingFolder, setDeletingFolder] = useState<{ name: string; count: number } | null>(null);

  const filteredRequests = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return requests;
    return requests.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        r.method.toLowerCase().includes(q) ||
        r.folder.toLowerCase().includes(q)
    );
  }, [requests, query]);

  const { rootFolders, rootItems: rootRequests } = useMemo(
    () => buildFolderTree(filteredRequests, folders, (r) => r.folder, !query.trim()),
    [filteredRequests, folders, query]
  );

  const isSearching = query.trim().length > 0;

  const toggleFolder = (folderKey: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [folderKey]: !prev[folderKey] }));
  };

  const handleDropOnRequest = (
    e: React.DragEvent<HTMLDivElement>,
    targetReq: SavedHttpRequest,
    position: 'before' | 'after'
  ) => {
    const sourceId = e.dataTransfer.getData('text/plain') || draggingId;
    setDropTarget(null);
    setDragOverFolder(null);
    setDraggingId(null);

    if (!sourceId || sourceId === targetReq.id) return;
    const sourceReq = requests.find((r) => r.id === sourceId);
    if (!sourceReq) return;

    const remaining = requests.filter((r) => r.id !== sourceId);
    const targetIdx = remaining.findIndex((r) => r.id === targetReq.id);
    if (targetIdx < 0) return;

    const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
    const updatedSource: SavedHttpRequest = { ...sourceReq, folder: targetReq.folder };
    remaining.splice(insertIdx, 0, updatedSource);

    const payload = remaining.map((r, idx) => ({
      id: r.id,
      folder: r.folder,
      position: idx,
    }));
    onReorderRequests(payload);
  };

  const examplesByRequest = useMemo(() => {
    const map = new Map<string, HttpExample[]>();
    for (const ex of examples) {
      const list = map.get(ex.httpRequestId) ?? [];
      list.push(ex);
      map.set(ex.httpRequestId, list);
    }
    return map;
  }, [examples]);

  const renderRequestRow = (req: SavedHttpRequest) => {
    const active = req.id === activeRequestId;
    const showBefore = dropTarget?.id === req.id && dropTarget.position === 'before';
    const showAfter = dropTarget?.id === req.id && dropTarget.position === 'after';
    const reqExamples = examplesByRequest.get(req.id) ?? [];
    const isExamplesOpen =
      Boolean(expandedExamples[req.id]) || reqExamples.some((ex) => ex.id === activeExampleId);

    return (
      <div key={req.id}>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('text/plain', req.id);
            e.dataTransfer.effectAllowed = 'move';
            setDraggingId(req.id);
          }}
          onDragEnd={() => {
            setDraggingId(null);
            setDragOverFolder(null);
            setDropTarget(null);
          }}
          onDragOver={(e) => {
            if (draggingFolder || e.dataTransfer.types.includes('application/x-mockshare-folder')) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            const pos = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
            setDropTarget({ id: req.id, position: pos });
          }}
          onDrop={(e) => {
            if (draggingFolder || e.dataTransfer.types.includes('application/x-mockshare-folder')) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            const pos = dropTarget?.id === req.id ? dropTarget.position : 'after';
            handleDropOnRequest(e, req, pos);
          }}
          onClick={() => onSelectRequest(req)}
          className={`group relative flex cursor-pointer items-center justify-between gap-2 border-b border-[#F1EFEA] px-3.5 py-2.5 transition ${
            active && !activeExampleId ? 'bg-[#F1EFEA]' : 'hover:bg-[#F5F4F0]'
          } ${draggingId === req.id ? 'opacity-50' : ''}`}
        >
          {showBefore && (
            <div className="pointer-events-none absolute inset-x-2 top-0 h-0.5 rounded-full bg-[#247BA0]" />
          )}
          {showAfter && (
            <div className="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#247BA0]" />
          )}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <MethodBadge method={req.method} />
            <span className="truncate text-xs font-medium text-[#50514F]">{req.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {reqExamples.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedExamples((prev) => ({ ...prev, [req.id]: !prev[req.id] }));
                }}
                className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium transition ${
                  isExamplesOpen
                    ? 'bg-[#247BA0]/12 text-[#247BA0]'
                    : 'text-[#50514F]/60 hover:bg-[#E7E5E0] hover:text-[#247BA0]'
                }`}
                title={`${isExamplesOpen ? 'Hide' : 'View'} ${reqExamples.length} example(s)`}
                aria-label={`Toggle examples for ${req.name}`}
              >
                <FileText className="h-3 w-3" />
                <span className="font-mono tabular-nums">{reqExamples.length}</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${
                    isExamplesOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                await onDeleteRequest(req);
              }}
              className="hidden rounded p-1 text-[#50514F]/50 hover:bg-[#F25F5C]/12 hover:text-[#F25F5C] group-hover:block"
              title="Delete request"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        {reqExamples.length > 0 && isExamplesOpen && (
          <div className="border-b border-[#F1EFEA] bg-[#FAF9F6]/70">
            {reqExamples.map((ex) => {
              const exActive = ex.id === activeExampleId;
              return (
                <div
                  key={ex.id}
                  onClick={() => onSelectExample?.(ex)}
                  className={`group flex cursor-pointer items-center justify-between gap-2 py-1.5 pl-7 pr-3 transition ${
                    exActive ? 'bg-[#247BA0]/10 text-[#247BA0]' : 'hover:bg-[#F1EFEA]/80'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      className={`shrink-0 rounded px-1 py-0.2 font-mono text-[9px] font-semibold ${
                        ex.statusCode < 400
                          ? 'bg-[#70C1B3]/20 text-[#265C53]'
                          : 'bg-[#F25F5C]/15 text-[#B8322F]'
                      }`}
                    >
                      {ex.statusCode}
                    </span>
                    <span className="truncate text-[11px] font-medium text-[#50514F]/85">
                      {ex.name}
                    </span>
                  </div>
                  {onDeleteExample && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await onDeleteExample(ex);
                      }}
                      className="hidden rounded p-0.5 text-[#50514F]/45 hover:bg-[#F25F5C]/12 hover:text-[#F25F5C] group-hover:block"
                      title="Delete example"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="flex h-full w-full flex-col overflow-hidden bg-[#FAF9F6]">
      <div className="flex items-center justify-between gap-2 border-b border-[#EFECE6] px-3.5 py-2.5">
        <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-[#50514F]/70">
          HTTP Requests ({requests.length})
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="secondary"
            size="icon"
            onClick={() => {
              setNewFolderParent('');
              setNewFolderInput('');
              setNewFolderOpen(true);
            }}
            title="New Folder"
            aria-label="New Folder"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[#247BA0]" />
          </Button>
          <Button variant="primary" size="xs" onClick={() => onNewRequest('')}>
            <Plus className="h-3 w-3" /> New
          </Button>
        </div>
      </div>

      {/* Environment Bar */}
      <div className="flex items-center gap-1.5 border-b border-[#EFECE6] px-3 py-2">
        <Globe className="h-3.5 w-3.5 shrink-0 text-[#247BA0]" />
        <div className="min-w-0 flex-1">
          <Dropdown
            ariaLabel="Active Environment"
            value={activeEnvId}
            onChange={onSelectEnvironment}
            className="w-full"
            triggerClassName="w-full bg-white text-xs"
            options={[
              { value: '', label: 'No Environment' },
              ...environments.map((e) => ({ value: e.id, label: e.name })),
            ]}
          />
        </div>
        <Button
          variant="secondary"
          size="icon"
          onClick={onOpenEnvModal}
          title="Manage Environments"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#50514F]" />
        </Button>
      </div>

      {/* Search */}
      {(requests.length > 0 || folders.length > 0) && (
        <div className="border-b border-[#EFECE6] px-3 py-2">
          <div className="flex items-center gap-2 rounded-lg border border-[#E2E1DC] bg-white px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#50514F]/45" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter requests or folders..."
              className="w-full bg-transparent text-xs text-[#50514F] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[#50514F]/45 hover:text-[#50514F]"
                aria-label="Clear filter"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Folders & Requests Tree */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {requests.length === 0 && folders.length === 0 ? (
          <div className="p-5 text-center text-xs text-[#50514F]/60">
            No saved requests yet. Hit an endpoint and click Save.
          </div>
        ) : filteredRequests.length === 0 && isSearching ? (
          <div className="p-5 text-center text-xs text-[#50514F]/60">
            No requests match &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <>
            {(() => {
              const renderFolderNode = (
                node: FolderTreeNode<SavedHttpRequest>,
                depth: number
              ) => {
                const isCollapsed = !isSearching && Boolean(collapsedFolders[node.fullPath]);
                const isDropTarget = dragOverFolder === node.fullPath;

                return (
                  <div
                    key={node.fullPath}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverFolder !== node.fullPath) setDragOverFolder(node.fullPath);
                    }}
                    onDragLeave={(e) => {
                      e.stopPropagation();
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverFolder((prev) => (prev === node.fullPath ? null : prev));
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const draggedFolder =
                        e.dataTransfer.getData('application/x-mockshare-folder') || draggingFolder;
                      const reqId = e.dataTransfer.getData('text/plain') || draggingId;
                      setDragOverFolder(null);
                      setDraggingFolder(null);
                      setDraggingId(null);
                      setDropTarget(null);
                      if (draggedFolder) {
                        if (
                          draggedFolder !== node.fullPath &&
                          !node.fullPath.startsWith(`${draggedFolder}/`)
                        ) {
                          const leafName = draggedFolder.split('/').pop() || draggedFolder;
                          const nextPath = `${node.fullPath}/${leafName}`;
                          if (nextPath !== draggedFolder) {
                            void onRenameFolder(draggedFolder, nextPath);
                          }
                        }
                        return;
                      }
                      if (reqId) onMoveToFolder(reqId, node.fullPath);
                    }}
                    className={`transition ${
                      isDropTarget ? 'bg-[#70C1B3]/15 ring-1 ring-inset ring-[#70C1B3]' : ''
                    } ${draggingFolder === node.fullPath ? 'opacity-50' : ''}`}
                  >
                    <div
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData('application/x-mockshare-folder', node.fullPath);
                        e.dataTransfer.effectAllowed = 'move';
                        setDraggingFolder(node.fullPath);
                      }}
                      onDragEnd={() => {
                        setDraggingFolder(null);
                        setDragOverFolder(null);
                        setDropTarget(null);
                      }}
                      style={{ paddingLeft: `${12 + depth * 14}px` }}
                      className="group flex cursor-grab items-center justify-between border-b border-[#EFECE6] bg-[#F5F4F0] pr-3 py-1.5 active:cursor-grabbing"
                    >
                      <button
                        type="button"
                        onClick={() => toggleFolder(node.fullPath)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#50514F]/60" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#50514F]/60" />
                        )}
                        {isCollapsed ? (
                          <Folder className="h-3.5 w-3.5 shrink-0 text-[#247BA0]" />
                        ) : (
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#247BA0]" />
                        )}
                        <span className="truncate text-[11px] font-semibold text-[#50514F]">
                          {node.name}
                        </span>
                        <span className="rounded-full bg-[#E7E5E0] px-1.5 py-0.2 font-mono text-[10px] text-[#50514F]/75">
                          {node.totalCount}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => {
                            setNewFolderParent(node.fullPath);
                            setNewFolderInput('');
                            setNewFolderOpen(true);
                          }}
                          className="rounded p-1 text-[#50514F]/70 hover:bg-[#E7E5E0] hover:text-[#247BA0]"
                          title={`New subfolder in ${node.name}`}
                        >
                          <FolderPlus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onNewRequest(node.fullPath)}
                          className="rounded p-1 text-[#50514F]/70 hover:bg-[#E7E5E0] hover:text-[#247BA0]"
                          title={`Add request to ${node.fullPath}`}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingFolder(node.fullPath);
                            setRenameFolderInput(node.name);
                          }}
                          className="rounded p-1 text-[#50514F]/70 hover:bg-[#E7E5E0] hover:text-[#50514F]"
                          title="Rename folder"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (node.totalCount > 0) {
                              setDeletingFolder({ name: node.fullPath, count: node.totalCount });
                            } else {
                              onDeleteFolder(node.fullPath);
                            }
                          }}
                          className="rounded p-1 text-[#50514F]/70 hover:bg-[#F25F5C]/15 hover:text-[#F25F5C]"
                          title="Delete folder"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    {!isCollapsed && (
                      <div>
                        {node.children.map((child) => renderFolderNode(child, depth + 1))}
                        <div style={{ paddingLeft: `${8 + depth * 10}px` }}>
                          {node.items.length === 0 && node.children.length === 0 ? (
                            <div className="border-b border-[#F1EFEA] px-3 py-2 text-[11px] italic text-[#50514F]/45">
                              Empty folder — drag a request here
                            </div>
                          ) : (
                            node.items.map(renderRequestRow)
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              };

              return rootFolders.map((node) => renderFolderNode(node, 0));
            })()}

            {/* Root requests outside folders */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverFolder !== '__ROOT__') setDragOverFolder('__ROOT__');
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverFolder((prev) => (prev === '__ROOT__' ? null : prev));
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const draggedFolder =
                  e.dataTransfer.getData('application/x-mockshare-folder') || draggingFolder;
                const reqId = e.dataTransfer.getData('text/plain') || draggingId;
                setDragOverFolder(null);
                setDraggingFolder(null);
                setDraggingId(null);
                setDropTarget(null);
                if (draggedFolder) {
                  if (draggedFolder.includes('/')) {
                    const leafName = draggedFolder.split('/').pop() || draggedFolder;
                    void onRenameFolder(draggedFolder, leafName);
                  }
                  return;
                }
                if (reqId) onMoveToFolder(reqId, '');
              }}
              className={`flex-1 ${
                dragOverFolder === '__ROOT__' ? 'bg-[#70C1B3]/10' : ''
              }`}
            >
              {rootRequests.map(renderRequestRow)}
            </div>
          </>
        )}
      </div>

      {/* New Folder Modal */}
      <ModalDialog
        open={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        title={newFolderParent ? 'New Subfolder' : 'New HTTP Folder'}
        maxWidthClass="max-w-sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const cleanChild = normalizeFolderPath(newFolderInput);
            if (!cleanChild) return;
            const fullPath = newFolderParent ? `${newFolderParent}/${cleanChild}` : cleanChild;
            setCreatingFolder(true);
            try {
              await onCreateFolder(fullPath);
              setNewFolderOpen(false);
            } finally {
              setCreatingFolder(false);
            }
          }}
          className="space-y-4 p-6"
        >
          {newFolderParent && (
            <div className="rounded-lg bg-[#FAF9F6] px-3 py-1.5 font-mono text-[11px] text-[#50514F]/75">
              Inside: <strong className="text-[#247BA0]">{newFolderParent}/</strong>
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">Folder Name</label>
            <Input
              autoFocus
              value={newFolderInput}
              onChange={(e) => setNewFolderInput(e.target.value)}
              placeholder="e.g. Auth or Auth/OAuth"
              className="w-full py-2 text-sm"
              required
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
            <Button type="button" variant="secondary" onClick={() => setNewFolderOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={creatingFolder || !normalizeFolderPath(newFolderInput)}
            >
              {creatingFolder ? 'Creating...' : 'Create Folder'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Rename Folder Modal */}
      <ModalDialog
        open={Boolean(renamingFolder)}
        onClose={() => setRenamingFolder(null)}
        title="Rename Folder"
        maxWidthClass="max-w-sm"
      >
        {(() => {
          const parentPath =
            renamingFolder && renamingFolder.includes('/')
              ? renamingFolder.slice(0, renamingFolder.lastIndexOf('/'))
              : '';
          const cleanLeaf = renameFolderInput.replace(/\//g, '').trim();
          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!renamingFolder || !cleanLeaf) return;
                const fullNewName = parentPath ? `${parentPath}/${cleanLeaf}` : cleanLeaf;
                setRenaming(true);
                try {
                  await onRenameFolder(renamingFolder, fullNewName);
                  setRenamingFolder(null);
                } finally {
                  setRenaming(false);
                }
              }}
              className="space-y-4 p-6"
            >
              {parentPath && (
                <div className="rounded-lg bg-[#FAF9F6] px-3 py-1.5 font-mono text-[11px] text-[#50514F]/75">
                  Inside: <strong className="text-[#247BA0]">{parentPath}/</strong>
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                  New Folder Name
                </label>
                <Input
                  autoFocus
                  value={renameFolderInput}
                  onChange={(e) => setRenameFolderInput(e.target.value)}
                  className="w-full py-2 text-sm"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
                <Button type="button" variant="secondary" onClick={() => setRenamingFolder(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={renaming || !cleanLeaf}>
                  {renaming ? 'Renaming...' : 'Rename'}
                </Button>
              </div>
            </form>
          );
        })()}
      </ModalDialog>

      {/* Confirm Delete Non-Empty Folder */}
      <ConfirmModal
        open={Boolean(deletingFolder)}
        title="Delete Folder?"
        message={
          deletingFolder
            ? `Folder "${deletingFolder.name}" contains ${deletingFolder.count} saved HTTP request(s). Deleting it will permanently delete all requests inside.`
            : ''
        }
        confirmLabel="Delete Folder"
        cancelLabel="Cancel"
        onClose={() => setDeletingFolder(null)}
        onConfirm={async () => {
          if (!deletingFolder) return;
          await onDeleteFolder(deletingFolder.name);
        }}
      />
    </aside>
  );
}
