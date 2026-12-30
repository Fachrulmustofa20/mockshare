import {
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Folder,
  FolderOpen,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Endpoint } from '../types';
import { buildFolderTree, normalizeFolderPath, type FolderTreeNode } from '../utils/folderTree';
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
  onCreateFolder: (folderName: string) => Promise<void>;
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
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
}: EndpointsSidebarProps) {
  const [query, setQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [draggingEndpointId, setDraggingEndpointId] = useState<string | null>(null);
  const [draggingFolder, setDraggingFolder] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [newFolderInput, setNewFolderInput] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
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

  const { rootFolders, rootItems: rootEndpoints } = useMemo(
    () => buildFolderTree(filteredEndpoints, folders, (ep) => ep.folder, !query.trim()),
    [filteredEndpoints, folders, query]
  );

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
          <Button
            variant="secondary"
            size="icon"
            onClick={() => {
              setNewFolderParent('');
              setNewFolderInput('');
            }}
            title="New Folder"
            aria-label="New Folder"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[#247BA0]" />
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
            {(() => {
              const renderFolderNode = (
                node: FolderTreeNode<Endpoint>,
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
                      if (dragOverFolder !== node.fullPath) {
                        setDragOverFolder(node.fullPath);
                      }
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
                      const epId = e.dataTransfer.getData('text/plain') || draggingEndpointId;
                      setDragOverFolder(null);
                      setDraggingFolder(null);
                      setDraggingEndpointId(null);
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
                      if (epId) {
                        onMoveToFolder(epId, node.fullPath);
                      }
                    }}
                    className={`transition ${
                      isDropTarget ? 'bg-[#247BA0]/8 ring-1 ring-inset ring-[#247BA0]/45' : ''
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
                      className={`group flex cursor-grab items-center justify-between border-b border-[#EFECE6] pr-3 py-1.5 transition active:cursor-grabbing ${
                        isDropTarget ? 'bg-[#247BA0]/15' : 'bg-[#F1F0EC]/80'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleFolder(node.fullPath)}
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
                        <span className="truncate">{node.name}</span>
                        <span className="ml-1 rounded bg-white/80 px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-[#50514F]/65">
                          {node.totalCount}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setNewFolderParent(node.fullPath);
                            setNewFolderInput('');
                          }}
                          title={`New subfolder in ${node.name}`}
                          aria-label={`New subfolder in ${node.name}`}
                          className="p-1"
                        >
                          <FolderPlus className="h-3 w-3 text-[#247BA0]" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setRenamingFolder(node.fullPath);
                            setNewFolderName(node.name);
                          }}
                          title={`Edit folder ${node.fullPath}`}
                          aria-label={`Edit folder ${node.fullPath}`}
                          className="p-1"
                        >
                          <Edit3 className="h-3 w-3 text-[#50514F]/75" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            if (node.totalCount > 0) {
                              setDeletingFolder({ name: node.fullPath, count: node.totalCount });
                            } else {
                              onDeleteFolder(node.fullPath);
                            }
                          }}
                          title={`Delete folder ${node.fullPath}`}
                          aria-label={`Delete folder ${node.fullPath}`}
                          className="p-1 hover:bg-[#F25F5C]/10 hover:text-[#C43C39]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onAdd(node.fullPath)}
                          title={`Add endpoint to ${node.fullPath}`}
                          aria-label={`Add endpoint to ${node.fullPath}`}
                          className="p-1"
                        >
                          <Plus className="h-3 w-3 text-[#247BA0]" />
                        </Button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div>
                        {node.children.map((child) => renderFolderNode(child, depth + 1))}
                        <div style={{ paddingLeft: `${depth * 10}px` }}>
                          {node.items.map((ep) => (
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
                                if (draggingFolder) return;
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
                      </div>
                    )}
                  </div>
                );
              };

              return rootFolders.map((node) => renderFolderNode(node, 0));
            })()}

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
                const draggedFolder =
                  e.dataTransfer.getData('application/x-mockshare-folder') || draggingFolder;
                const epId = e.dataTransfer.getData('text/plain') || draggingEndpointId;
                setDragOverFolder(null);
                setDraggingFolder(null);
                setDraggingEndpointId(null);
                setDropTarget(null);
                if (draggedFolder) {
                  if (draggedFolder.includes('/')) {
                    const leafName = draggedFolder.split('/').pop() || draggedFolder;
                    void onRenameFolder(draggedFolder, leafName);
                  }
                  return;
                }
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
        open={newFolderParent !== null}
        title={newFolderParent ? 'New Subfolder' : 'New Folder'}
        onClose={() => setNewFolderParent(null)}
        maxWidthClass="max-w-xs"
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
              setNewFolderParent(null);
            } finally {
              setCreatingFolder(false);
            }
          }}
          className="space-y-4 p-5"
        >
          {newFolderParent && (
            <div className="rounded-lg bg-[#FAF9F6] px-3 py-1.5 font-mono text-[11px] text-[#50514F]/75">
              Inside: <strong className="text-[#247BA0]">{newFolderParent}/</strong>
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
              Folder Name
            </label>
            <Input
              type="text"
              autoFocus
              required
              value={newFolderInput}
              onChange={(e) => setNewFolderInput(e.target.value)}
              placeholder="e.g. Auth or Auth/OAuth"
              className="w-full py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setNewFolderParent(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={creatingFolder || !normalizeFolderPath(newFolderInput)}
            >
              {creatingFolder ? 'Creating...' : 'Create'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(renamingFolder)}
        title="Rename Folder"
        onClose={() => setRenamingFolder(null)}
        maxWidthClass="max-w-xs"
      >
        {(() => {
          const parentPath =
            renamingFolder && renamingFolder.includes('/')
              ? renamingFolder.slice(0, renamingFolder.lastIndexOf('/'))
              : '';
          const cleanLeaf = newFolderName.replace(/\//g, '').trim();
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
              className="space-y-4 p-5"
            >
              {parentPath && (
                <div className="rounded-lg bg-[#FAF9F6] px-3 py-1.5 font-mono text-[11px] text-[#50514F]/75">
                  Inside: <strong className="text-[#247BA0]">{parentPath}/</strong>
                </div>
              )}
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
                <Button type="submit" variant="primary" size="sm" disabled={renaming || !cleanLeaf}>
                  {renaming ? 'Saving...' : 'Rename'}
                </Button>
              </div>
            </form>
          );
        })()}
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
