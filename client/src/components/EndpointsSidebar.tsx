import {
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Folder,
  FolderOpen,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Endpoint } from '../types';
import { ConfirmModal } from './ConfirmModal';
import { EndpointListItem } from './EndpointListItem';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input } from './ui/Input';

interface EndpointsSidebarProps {
  endpoints: Endpoint[];
  folders: string[];
  activeEndpointId: string;
  shareableBaseUrl: string;
  onSelect: (id: string) => void;
  onAdd: (folder?: string) => void;
  onImportPostman: () => void;
  onExportPostman: () => void;
  onEdit: (ep: Endpoint) => void;
  onDelete: (ep: Endpoint) => void;
  onMoveToFolder: (endpointId: string, folder: string) => void;
  onReorderEndpoints: (items: { id: string; folder: string; position: number }[]) => Promise<void>;
  onRenameFolder: (oldName: string, newName: string) => Promise<void>;
  onDeleteFolder: (folderName: string) => Promise<void>;
}

export function EndpointsSidebar({
  endpoints,
  folders,
  activeEndpointId,
  shareableBaseUrl,
  onSelect,
  onAdd,
  onImportPostman,
  onExportPostman,
  onEdit,
  onDelete,
  onMoveToFolder,
  onReorderEndpoints,
  onRenameFolder,
  onDeleteFolder,
}: EndpointsSidebarProps) {
  const [query, setQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [draggingEndpointId, setDraggingEndpointId] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [deletingFolder, setDeletingFolder] = useState<{ name: string; count: number } | null>(null);

  const filteredEndpoints = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return endpoints;
    return endpoints.filter(
      (ep) =>
        ep.path.toLowerCase().includes(q) ||
        ep.name.toLowerCase().includes(q) ||
        ep.method.toLowerCase().includes(q) ||
        ep.folder.toLowerCase().includes(q)
    );
  }, [endpoints, query]);

  const { namedFolders, rootEndpoints } = useMemo(() => {
    const map = new Map<string, Endpoint[]>();
    const root: Endpoint[] = [];

    if (!query.trim()) {
      for (const f of folders) {
        if (f.trim()) map.set(f.trim(), []);
      }
    }

    for (const ep of filteredEndpoints) {
      const key = ep.folder.trim();
      if (!key) {
        root.push(ep);
      } else {
        const list = map.get(key) ?? [];
        list.push(ep);
        map.set(key, list);
      }
    }

    const sortedFolders = Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
    return { namedFolders: sortedFolders, rootEndpoints: root };
  }, [filteredEndpoints, folders, query]);

  const toggleFolder = (folderKey: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [folderKey]: !prev[folderKey] }));
  };

  const isSearching = query.trim().length > 0;

  const handleDropOnEndpoint = (
    e: React.DragEvent<HTMLDivElement>,
    targetEp: Endpoint,
    position: 'before' | 'after'
  ) => {
    const sourceId = e.dataTransfer.getData('text/plain') || draggingEndpointId;
    setDropTarget(null);
    setDragOverFolder(null);
    setDraggingEndpointId(null);

    if (!sourceId || sourceId === targetEp.id) return;
    const sourceEp = endpoints.find((ep) => ep.id === sourceId);
    if (!sourceEp) return;

    const remaining = endpoints.filter((ep) => ep.id !== sourceId);
    const targetIdx = remaining.findIndex((ep) => ep.id === targetEp.id);
    if (targetIdx < 0) return;

    const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
    const updatedSource: Endpoint = { ...sourceEp, folder: targetEp.folder };
    remaining.splice(insertIdx, 0, updatedSource);

    const payload = remaining.map((ep, idx) => ({
      id: ep.id,
      folder: ep.folder,
      position: idx,
    }));
    onReorderEndpoints(payload);
  };

  return (
    <aside
      data-tour="endpoints-sidebar"
      className="flex h-full flex-col overflow-hidden border-b border-[#E7E5E0] bg-[#FAF9F6] md:border-b-0"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#EFECE6] px-4 py-3">
        <h2 className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-[#50514F]/70">
          Endpoints ({endpoints.length})
        </h2>
        <div className="flex shrink-0 items-center gap-1">
          {endpoints.length > 0 && (
            <Button
              variant="secondary"
              size="icon"
              onClick={onExportPostman}
              title="Export Postman Collection (.json)"
              aria-label="Export Postman Collection"
            >
              <Download className="h-3.5 w-3.5 text-[#247BA0]" />
            </Button>
          )}
          <Button
            variant="secondary"
            size="xs"
            onClick={onImportPostman}
            title="Import Postman Collection or cURL"
          >
            <Upload className="h-3 w-3 text-[#247BA0]" /> Import
          </Button>
          <Button variant="primary" size="xs" onClick={() => onAdd('')}>
            <Plus className="h-3 w-3" /> Add
          </Button>
        </div>
      </div>

      {endpoints.length > 0 && (
        <div className="border-b border-[#EFECE6] px-3 py-2">
          <div className="flex items-center gap-2 rounded-lg border border-[#E2E1DC] bg-white px-2.5 py-1.5 focus-within:border-[#247BA0] focus-within:ring-2 focus-within:ring-[#247BA0]/15">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#50514F]/45" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter endpoints or folders..."
              aria-label="Filter endpoints"
              className="w-full bg-transparent text-xs text-[#50514F] placeholder:text-[#50514F]/45 focus:outline-none"
            />
            {query && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setQuery('')}
                aria-label="Clear filter"
                className="p-0.5"
              >
                <X className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-1 flex-col overflow-y-auto">
        {endpoints.length === 0 && folders.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#50514F]/65">
            No endpoints yet. Click &ldquo;Add&rdquo; to create one.
          </div>
        ) : filteredEndpoints.length === 0 && isSearching ? (
          <div className="p-6 text-center text-xs text-[#50514F]/65">
            No endpoints match &ldquo;{query}&rdquo;.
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
                    if (dragOverFolder !== folderKey) {
                      setDragOverFolder(folderKey);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverFolder((prev) => (prev === folderKey ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const epId = e.dataTransfer.getData('text/plain') || draggingEndpointId;
                    setDragOverFolder(null);
                    setDraggingEndpointId(null);
                    if (epId) {
                      onMoveToFolder(epId, folderKey);
                    }
                  }}
                  className={`transition ${
                    isDropTarget ? 'bg-[#247BA0]/8 ring-1 ring-inset ring-[#247BA0]/45' : ''
                  }`}
                >
                  <div
                    className={`group flex items-center justify-between border-b border-[#EFECE6] px-3 py-1.5 transition ${
                      isDropTarget ? 'bg-[#247BA0]/15' : 'bg-[#F1F0EC]/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFolder(folderKey)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-semibold text-[#50514F]/85 hover:text-[#50514F]"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#50514F]/55" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#50514F]/55" />
                      )}
                      {isCollapsed ? (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-[#247BA0]" />
                      ) : (
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#247BA0]" />
                      )}
                      <span className="truncate">{folderKey}</span>
                      <span className="ml-1 rounded bg-white/80 px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-[#50514F]/65">
                        {items.length}
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setRenamingFolder(folderKey);
                          setNewFolderName(folderKey);
                        }}
                        title={`Edit folder ${folderKey}`}
                        aria-label={`Edit folder ${folderKey}`}
                        className="p-1"
                      >
                        <Edit3 className="h-3 w-3 text-[#50514F]/75" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          if (items.length > 0) {
                            setDeletingFolder({ name: folderKey, count: items.length });
                          } else {
                            onDeleteFolder(folderKey);
                          }
                        }}
                        title={`Delete folder ${folderKey}`}
                        aria-label={`Delete folder ${folderKey}`}
                        className="p-1 hover:bg-[#F25F5C]/10 hover:text-[#C43C39]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onAdd(folderKey)}
                        title={`Add endpoint to ${folderKey}`}
                        aria-label={`Add endpoint to ${folderKey}`}
                        className="p-1"
                      >
                        <Plus className="h-3 w-3 text-[#247BA0]" />
                      </Button>
                    </div>
                  </div>

                  {!isCollapsed &&
                    items.map((ep) => (
                      <EndpointListItem
                        key={ep.id}
                        endpoint={ep}
                        selected={ep.id === activeEndpointId}
                        shareableUrl={`${shareableBaseUrl}${ep.path}`}
                        dropIndicator={
                          dropTarget?.id === ep.id && draggingEndpointId !== ep.id
                            ? dropTarget.position
                            : null
                        }
                        onSelect={() => onSelect(ep.id)}
                        onEdit={() => onEdit(ep)}
                        onDelete={() => onDelete(ep)}
                        onDragStart={(id) => setDraggingEndpointId(id)}
                        onDragEnd={() => {
                          setDraggingEndpointId(null);
                          setDragOverFolder(null);
                          setDropTarget(null);
                        }}
                        onDragOverItem={(_, pos) => {
                          setDragOverFolder(null);
                          setDropTarget((prev) =>
                            prev?.id === ep.id && prev.position === pos
                              ? prev
                              : { id: ep.id, position: pos }
                          );
                        }}
                        onDropOnItem={(e, pos) => handleDropOnEndpoint(e, ep, pos)}
                      />
                    ))}
                </div>
              );
            })}

            {/* Root endpoints (outside any folder) + drop target to move out of a folder */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverFolder !== '') {
                  setDragOverFolder('');
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverFolder((prev) => (prev === '' ? null : prev));
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const epId = e.dataTransfer.getData('text/plain') || draggingEndpointId;
                setDragOverFolder(null);
                setDraggingEndpointId(null);
                if (epId) {
                  onMoveToFolder(epId, '');
                }
              }}
              className={`min-h-[48px] flex-1 transition ${
                dragOverFolder === '' ? 'bg-[#247BA0]/8 ring-1 ring-inset ring-[#247BA0]/45' : ''
              }`}
            >
              {rootEndpoints.map((ep) => (
                <EndpointListItem
                  key={ep.id}
                  endpoint={ep}
                  selected={ep.id === activeEndpointId}
                  shareableUrl={`${shareableBaseUrl}${ep.path}`}
                  dropIndicator={
                    dropTarget?.id === ep.id && draggingEndpointId !== ep.id
                      ? dropTarget.position
                      : null
                  }
                  onSelect={() => onSelect(ep.id)}
                  onEdit={() => onEdit(ep)}
                  onDelete={() => onDelete(ep)}
                  onDragStart={(id) => setDraggingEndpointId(id)}
                  onDragEnd={() => {
                    setDraggingEndpointId(null);
                    setDragOverFolder(null);
                    setDropTarget(null);
                  }}
                  onDragOverItem={(_, pos) => {
                    setDragOverFolder(null);
                    setDropTarget((prev) =>
                      prev?.id === ep.id && prev.position === pos
                        ? prev
                        : { id: ep.id, position: pos }
                    );
                  }}
                  onDropOnItem={(e, pos) => handleDropOnEndpoint(e, ep, pos)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      <ModalDialog
        open={Boolean(renamingFolder)}
        title="Rename Folder"
        onClose={() => setRenamingFolder(null)}
        maxWidthClass="max-w-xs"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!renamingFolder || !newFolderName.trim()) return;
            setRenaming(true);
            try {
              await onRenameFolder(renamingFolder, newFolderName.trim());
              setRenamingFolder(null);
            } finally {
              setRenaming(false);
            }
          }}
          className="space-y-4 p-5"
        >
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
              Folder Name
            </label>
            <Input
              type="text"
              autoFocus
              required
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              className="w-full py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setRenamingFolder(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={renaming}>
              {renaming ? 'Saving...' : 'Rename'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmModal
        open={Boolean(deletingFolder)}
        title="Delete Folder?"
        message={
          deletingFolder
            ? `Folder "${deletingFolder.name}" contains ${deletingFolder.count} endpoint(s). Deleting this folder will permanently delete all endpoints inside it.`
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
