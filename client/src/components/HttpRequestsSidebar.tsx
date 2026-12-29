import {
  ChevronDown,
  ChevronRight,
  Edit3,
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
import type { Environment, SavedHttpRequest } from '../types';
import { ConfirmModal } from './ConfirmModal';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Dropdown } from './ui/Dropdown';
import { Input } from './ui/Input';

interface HttpRequestsSidebarProps {
  requests: SavedHttpRequest[];
  folders: string[];
  activeRequestId: string;
  environments: Environment[];
  activeEnvId: string;
  onSelectEnvironment: (envId: string) => Promise<void>;
  onOpenEnvModal: () => void;
  onSelectRequest: (req: SavedHttpRequest) => void;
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
  folders,
  activeRequestId,
  environments,
  activeEnvId,
  onSelectEnvironment,
  onOpenEnvModal,
  onSelectRequest,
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
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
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

  const { namedFolders, rootRequests } = useMemo(() => {
    const map = new Map<string, SavedHttpRequest[]>();
    const root: SavedHttpRequest[] = [];

    if (!query.trim()) {
      for (const f of folders) {
        if (f.trim()) map.set(f.trim(), []);
      }
    }

    for (const req of filteredRequests) {
      const key = req.folder.trim();
      if (!key) {
        root.push(req);
      } else {
        const list = map.get(key) ?? [];
        list.push(req);
        map.set(key, list);
      }
    }

    const sortedFolders = Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
    return { namedFolders: sortedFolders, rootRequests: root };
  }, [filteredRequests, folders, query]);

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

  const renderRequestRow = (req: SavedHttpRequest) => {
    const active = req.id === activeRequestId;
    const showBefore = dropTarget?.id === req.id && dropTarget.position === 'before';
    const showAfter = dropTarget?.id === req.id && dropTarget.position === 'after';

    return (
      <div
        key={req.id}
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
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const pos = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
          setDropTarget({ id: req.id, position: pos });
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const pos = dropTarget?.id === req.id ? dropTarget.position : 'after';
          handleDropOnRequest(e, req, pos);
        }}
        onClick={() => onSelectRequest(req)}
        className={`group relative flex cursor-pointer items-center justify-between gap-2 border-b border-[#F1EFEA] px-3.5 py-2.5 transition ${
          active ? 'bg-[#F1EFEA]' : 'hover:bg-[#F5F4F0]'
        } ${draggingId === req.id ? 'opacity-50' : ''}`}
      >
        {showBefore && (
          <div className="pointer-events-none absolute inset-x-2 top-0 h-0.5 rounded-full bg-[#247BA0]" />
        )}
        {showAfter && (
          <div className="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#247BA0]" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <MethodBadge method={req.method} />
            <span className="truncate text-xs font-medium text-[#50514F]">{req.name}</span>
          </div>
          <div className="mt-0.5 truncate font-mono text-[10px] text-[#50514F]/60">{req.url}</div>
        </div>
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
            {namedFolders.map(([folderKey, items]) => {
              const isCollapsed = !isSearching && Boolean(collapsedFolders[folderKey]);
              const isDropTarget = dragOverFolder === folderKey;

              return (
                <div
                  key={folderKey}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverFolder !== folderKey) setDragOverFolder(folderKey);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverFolder((prev) => (prev === folderKey ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const reqId = e.dataTransfer.getData('text/plain') || draggingId;
                    setDragOverFolder(null);
                    setDraggingId(null);
                    if (reqId) onMoveToFolder(reqId, folderKey);
                  }}
                  className={`transition ${
                    isDropTarget ? 'bg-[#70C1B3]/15 ring-1 ring-inset ring-[#70C1B3]' : ''
                  }`}
                >
                  <div className="group flex items-center justify-between border-b border-[#EFECE6] bg-[#F5F4F0] px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => toggleFolder(folderKey)}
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
                        {folderKey}
                      </span>
                      <span className="rounded-full bg-[#E7E5E0] px-1.5 py-0.2 font-mono text-[10px] text-[#50514F]/75">
                        {items.length}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => onNewRequest(folderKey)}
                        className="rounded p-1 text-[#50514F]/70 hover:bg-[#E7E5E0] hover:text-[#247BA0]"
                        title={`Add request to ${folderKey}`}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingFolder(folderKey);
                          setRenameFolderInput(folderKey);
                        }}
                        className="rounded p-1 text-[#50514F]/70 hover:bg-[#E7E5E0] hover:text-[#50514F]"
                        title="Rename folder"
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (items.length > 0) {
                            setDeletingFolder({ name: folderKey, count: items.length });
                          } else {
                            onDeleteFolder(folderKey);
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
                    <div className="pl-2">
                      {items.length === 0 ? (
                        <div className="border-b border-[#F1EFEA] px-3 py-2 text-[11px] italic text-[#50514F]/45">
                          Empty folder — drag a request here
                        </div>
                      ) : (
                        items.map(renderRequestRow)
                      )}
                    </div>
                  )}
                </div>
              );
            })}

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
                const reqId = e.dataTransfer.getData('text/plain') || draggingId;
                setDragOverFolder(null);
                setDraggingId(null);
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
        title="New HTTP Folder"
        maxWidthClass="max-w-sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const trimmed = newFolderInput.trim();
            if (!trimmed) return;
            setCreatingFolder(true);
            try {
              await onCreateFolder(trimmed);
              setNewFolderOpen(false);
            } finally {
              setCreatingFolder(false);
            }
          }}
          className="space-y-4 p-6"
        >
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">Folder Name</label>
            <Input
              autoFocus
              value={newFolderInput}
              onChange={(e) => setNewFolderInput(e.target.value)}
              placeholder="e.g. Auth, Orders, Payments"
              className="w-full py-2 text-sm"
              required
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
            <Button type="button" variant="secondary" onClick={() => setNewFolderOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={creatingFolder || !newFolderInput.trim()}>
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
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!renamingFolder || !renameFolderInput.trim()) return;
            setRenaming(true);
            try {
              await onRenameFolder(renamingFolder, renameFolderInput.trim());
              setRenamingFolder(null);
            } finally {
              setRenaming(false);
            }
          }}
          className="space-y-4 p-6"
        >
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
            <Button type="submit" variant="primary" disabled={renaming || !renameFolderInput.trim()}>
              {renaming ? 'Renaming...' : 'Rename'}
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
    </aside>
  );
}
