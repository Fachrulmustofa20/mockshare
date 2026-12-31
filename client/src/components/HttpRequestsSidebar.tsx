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
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Environment, HttpExample, SavedHttpRequest } from '../types';
import { useSidebarPointerDnd } from '../hooks/useSidebarPointerDnd';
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
  onRenameRequest?: (req: SavedHttpRequest, newName: string) => Promise<void>;
  onCreateExampleFromRequest?: (req: SavedHttpRequest) => Promise<void>;
  onSelectExample?: (example: HttpExample) => void;
  onRenameExample?: (example: HttpExample, newName: string) => Promise<void>;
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
  onRenameRequest,
  onCreateExampleFromRequest,
  onSelectExample,
  onRenameExample,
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

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderParent, setNewFolderParent] = useState('');
  const [newFolderInput, setNewFolderInput] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameFolderInput, setRenameFolderInput] = useState('');
  const [renaming, setRenaming] = useState(false);

  const [deletingFolder, setDeletingFolder] = useState<{ name: string; count: number } | null>(null);
  const [deletingRequest, setDeletingRequest] = useState<SavedHttpRequest | null>(null);
  const [renamingItem, setRenamingItem] = useState<
    | { kind: 'request'; item: SavedHttpRequest }
    | { kind: 'example'; item: HttpExample }
    | null
  >(null);
  const [renameItemInput, setRenameItemInput] = useState('');
  const [renamingItemSaving, setRenamingItemSaving] = useState(false);

  const [contextMenu, setContextMenu] = useState<
    | { kind: 'panel'; x: number; y: number }
    | { kind: 'folder'; x: number; y: number; node: FolderTreeNode<SavedHttpRequest> }
    | { kind: 'request'; x: number; y: number; req: SavedHttpRequest }
    | { kind: 'example'; x: number; y: number; ex: HttpExample }
    | null
  >(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (contextMenuRef.current?.contains(e.target as Node)) return;
      setContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onScroll = () => setContextMenu(null);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [contextMenu]);

  const openContextMenu = (
    e: React.MouseEvent,
    menu:
      | { kind: 'panel' }
      | { kind: 'folder'; node: FolderTreeNode<SavedHttpRequest> }
      | { kind: 'request'; req: SavedHttpRequest }
      | { kind: 'example'; ex: HttpExample }
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 205);
    const y = Math.min(e.clientY, window.innerHeight - 190);
    setContextMenu({ ...menu, x: Math.max(8, x), y: Math.max(8, y) });
  };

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

  const {
    draggingItemId: draggingId,
    draggingFolder,
    dragOverFolder,
    dropTarget,
    dragGhost,
    justDraggedRef,
    startDrag,
  } = useSidebarPointerDnd(({ kind, idOrPath, targetFolder, dropTarget: dt }) => {
    if (kind === 'folder') {
      if (targetFolder === '__ROOT__') {
        if (idOrPath.includes('/')) {
          const leafName = idOrPath.split('/').pop() || idOrPath;
          void onRenameFolder(idOrPath, leafName);
        }
      } else if (
        targetFolder &&
        targetFolder !== idOrPath &&
        !targetFolder.startsWith(`${idOrPath}/`)
      ) {
        const leafName = idOrPath.split('/').pop() || idOrPath;
        const nextPath = `${targetFolder}/${leafName}`;
        if (nextPath !== idOrPath) {
          void onRenameFolder(idOrPath, nextPath);
        }
      }
      return;
    }

    if (dt) {
      const sourceReq = requests.find((r) => r.id === idOrPath);
      const targetReq = requests.find((r) => r.id === dt.id);
      if (!sourceReq || !targetReq || sourceReq.id === targetReq.id) return;
      const remaining = requests.filter((r) => r.id !== idOrPath);
      const targetIdx = remaining.findIndex((r) => r.id === targetReq.id);
      if (targetIdx < 0) return;
      const insertIdx = dt.position === 'before' ? targetIdx : targetIdx + 1;
      remaining.splice(insertIdx, 0, { ...sourceReq, folder: targetReq.folder });
      void onReorderRequests(
        remaining.map((r, idx) => ({ id: r.id, folder: r.folder, position: idx }))
      );
      return;
    }

    if (targetFolder === '__ROOT__') {
      void onMoveToFolder(idOrPath, '');
    } else if (targetFolder) {
      void onMoveToFolder(idOrPath, targetFolder);
    }
  });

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
          data-drop-item={req.id}
          onPointerDown={(e) => startDrag(e, { kind: 'item', idOrPath: req.id, label: req.name })}
          onContextMenu={(e) => openContextMenu(e, { kind: 'request', req })}
          onClick={() => {
            if (justDraggedRef.current) return;
            onSelectRequest(req);
          }}
          className={`group relative flex cursor-pointer select-none items-center justify-between gap-2 border-b border-[#F1EFEA] px-3.5 py-2.5 transition active:cursor-grabbing ${
            active && !activeExampleId ? 'bg-[#F1EFEA]' : 'hover:bg-[#F5F4F0]'
          } ${draggingId === req.id ? 'cursor-grabbing opacity-50' : ''}`}
        >
          {showBefore && (
            <div className="pointer-events-none absolute inset-x-2 top-0 h-0.5 rounded-full bg-[#247BA0]" />
          )}
          {showAfter && (
            <div className="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#247BA0]" />
          )}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {reqExamples.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedExamples((prev) => ({ ...prev, [req.id]: !prev[req.id] }));
                }}
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded transition ${
                  isExamplesOpen
                    ? 'text-[#247BA0] hover:bg-[#247BA0]/12'
                    : 'text-[#50514F]/60 hover:bg-[#E7E5E0] hover:text-[#247BA0]'
                }`}
                title={`${isExamplesOpen ? 'Hide' : 'View'} ${reqExamples.length} example(s)`}
                aria-label={`Toggle examples for ${req.name}`}
              >
                {isExamplesOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <MethodBadge method={req.method} />
            <span className="truncate text-xs font-medium text-[#50514F]">{req.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {reqExamples.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 px-1 text-[10px] font-mono tabular-nums text-[#50514F]/55"
                title={`${reqExamples.length} example(s)`}
              >
                <FileText className="h-2.5 w-2.5" />
                {reqExamples.length}
              </span>
            )}
            {onRenameRequest && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingItem({ kind: 'request', item: req });
                  setRenameItemInput(req.name);
                }}
                className="hidden rounded p-1 text-[#50514F]/50 hover:bg-[#E7E5E0] hover:text-[#50514F] group-hover:block"
                title="Rename request"
              >
                <Edit3 className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDeletingRequest(req);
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
                  onContextMenu={(e) => openContextMenu(e, { kind: 'example', ex })}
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
                  <div className="flex shrink-0 items-center gap-0.5">
                    {onRenameExample && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingItem({ kind: 'example', item: ex });
                          setRenameItemInput(ex.name);
                        }}
                        className="hidden rounded p-0.5 text-[#50514F]/45 hover:bg-[#E7E5E0] hover:text-[#50514F] group-hover:block"
                        title="Rename example"
                      >
                        <Edit3 className="h-2.5 w-2.5" />
                      </button>
                    )}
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
      <div
        onContextMenu={(e) => openContextMenu(e, { kind: 'panel' })}
        className="flex flex-1 flex-col overflow-y-auto"
      >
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
                    data-drop-folder={node.fullPath}
                    className={`transition ${
                      isDropTarget ? 'bg-[#70C1B3]/15 ring-1 ring-inset ring-[#70C1B3]' : ''
                    } ${draggingFolder === node.fullPath ? 'opacity-50' : ''}`}
                  >
                    <div
                      data-drop-folder-header={node.fullPath}
                      onPointerDown={(e) =>
                        startDrag(e, { kind: 'folder', idOrPath: node.fullPath, label: node.name })
                      }
                      onContextMenu={(e) => openContextMenu(e, { kind: 'folder', node })}
                      style={{ paddingLeft: `${12 + depth * 14}px` }}
                      className={`group flex cursor-pointer select-none items-center justify-between border-b border-[#EFECE6] bg-[#F5F4F0] pr-3 py-1.5 active:cursor-grabbing ${
                        draggingFolder === node.fullPath ? 'cursor-grabbing' : ''
                      }`}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (justDraggedRef.current) return;
                          toggleFolder(node.fullPath);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleFolder(node.fullPath);
                          }
                        }}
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
                      </div>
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
              data-drop-root="true"
              className={`min-h-[48px] flex-1 transition ${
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

      {/* Rename Request or Example Modal */}
      <ModalDialog
        open={Boolean(renamingItem)}
        onClose={() => setRenamingItem(null)}
        title={renamingItem?.kind === 'example' ? 'Rename Example' : 'Rename Endpoint'}
        maxWidthClass="max-w-sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const trimmed = renameItemInput.trim();
            if (!renamingItem || !trimmed) return;
            setRenamingItemSaving(true);
            try {
              if (renamingItem.kind === 'request') {
                await onRenameRequest?.(renamingItem.item, trimmed);
              } else {
                await onRenameExample?.(renamingItem.item, trimmed);
              }
              setRenamingItem(null);
            } finally {
              setRenamingItemSaving(false);
            }
          }}
          className="space-y-4 p-6"
        >
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
              {renamingItem?.kind === 'example' ? 'Example Name' : 'Endpoint Name'}
            </label>
            <Input
              autoFocus
              value={renameItemInput}
              onChange={(e) => setRenameItemInput(e.target.value)}
              className="w-full py-2 text-sm"
              required
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
            <Button type="button" variant="secondary" onClick={() => setRenamingItem(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={renamingItemSaving || !renameItemInput.trim()}
            >
              {renamingItemSaving ? 'Renaming...' : 'Rename'}
            </Button>
          </div>
        </form>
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

      <ConfirmModal
        open={Boolean(deletingRequest)}
        title="Delete Endpoint?"
        message={
          deletingRequest
            ? `Endpoint "${deletingRequest.name}" (${deletingRequest.method} ${deletingRequest.url}) and its saved examples will be permanently deleted.`
            : ''
        }
        confirmLabel="Delete Endpoint"
        cancelLabel="Cancel"
        onClose={() => setDeletingRequest(null)}
        onConfirm={async () => {
          if (!deletingRequest) return;
          await onDeleteRequest(deletingRequest);
        }}
      />
      {dragGhost && (
        <div
          style={{ left: dragGhost.x + 12, top: dragGhost.y + 12 }}
          className="pointer-events-none fixed z-[9999] max-w-[200px] truncate rounded-lg border border-[#247BA0]/35 bg-white px-2.5 py-1 text-xs font-medium text-[#247BA0] shadow-lg"
        >
          {dragGhost.label}
        </div>
      )}

      {contextMenu && (
        <div
          ref={contextMenuRef}
          role="menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-[9999] min-w-[185px] rounded-xl border border-[#E7E5E0] bg-white p-1.5 shadow-[0_12px_32px_rgba(80,81,79,0.16)]"
        >
          {contextMenu.kind === 'panel' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  setNewFolderParent('');
                  setNewFolderInput('');
                  setNewFolderOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[#247BA0]" />
                New Folder
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onNewRequest('');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
              >
                <Plus className="h-3.5 w-3.5 text-[#247BA0]" />
                New HTTP Request
              </button>
            </>
          )}

          {contextMenu.kind === 'folder' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.node.fullPath;
                  setContextMenu(null);
                  setNewFolderParent(target);
                  setNewFolderInput('');
                  setNewFolderOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[#247BA0]" />
                New Folder
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = contextMenu.node.fullPath;
                  setContextMenu(null);
                  onNewRequest(target);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
              >
                <Plus className="h-3.5 w-3.5 text-[#247BA0]" />
                New HTTP Request
              </button>
              <div className="my-1 border-t border-[#EFECE6]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { node } = contextMenu;
                  setContextMenu(null);
                  setRenamingFolder(node.fullPath);
                  setRenameFolderInput(node.name);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#50514F]/75" />
                Edit Folder
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { node } = contextMenu;
                  setContextMenu(null);
                  if (node.totalCount > 0) {
                    setDeletingFolder({ name: node.fullPath, count: node.totalCount });
                  } else {
                    void onDeleteFolder(node.fullPath);
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#C43C39] transition hover:bg-[#F25F5C]/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Folder
              </button>
            </>
          )}

          {contextMenu.kind === 'request' && (
            <>
              {onRenameRequest && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { req } = contextMenu;
                    setContextMenu(null);
                    setRenamingItem({ kind: 'request', item: req });
                    setRenameItemInput(req.name);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[#50514F]/75" />
                  Rename
                </button>
              )}
              {onCreateExampleFromRequest && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { req } = contextMenu;
                    setContextMenu(null);
                    void onCreateExampleFromRequest(req);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
                >
                  <FileText className="h-3.5 w-3.5 text-[#247BA0]" />
                  Create Example Response
                </button>
              )}
              <div className="my-1 border-t border-[#EFECE6]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { req } = contextMenu;
                  setContextMenu(null);
                  setDeletingRequest(req);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#C43C39] transition hover:bg-[#F25F5C]/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </>
          )}

          {contextMenu.kind === 'example' && (
            <>
              {onRenameExample && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { ex } = contextMenu;
                    setContextMenu(null);
                    setRenamingItem({ kind: 'example', item: ex });
                    setRenameItemInput(ex.name);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#50514F] transition hover:bg-[#F5F5F4]"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[#50514F]/75" />
                  Rename
                </button>
              )}
              {onDeleteExample && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { ex } = contextMenu;
                    setContextMenu(null);
                    void onDeleteExample(ex);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#C43C39] transition hover:bg-[#F25F5C]/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Example Response
                </button>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
