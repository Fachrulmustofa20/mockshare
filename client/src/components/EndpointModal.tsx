import { FolderPlus, Layers } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { Endpoint, HttpMethod } from '../types';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Dropdown } from './ui/Dropdown';
import { Input } from './ui/Input';
import { SegmentedControl } from './ui/SegmentedControl';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'];

interface EndpointModalProps {
  open: boolean;
  initial?: Endpoint | null;
  defaultFolder?: string;
  existingFolders?: string[];
  onClose: () => void;
  onSave: (data: {
    folder: string;
    method: HttpMethod;
    path: string;
    name: string;
  }) => Promise<void>;
  onCreateFolder?: (name: string) => Promise<void>;
}

export function EndpointModal({
  open,
  initial,
  defaultFolder = '',
  existingFolders = [],
  onClose,
  onSave,
  onCreateFolder,
}: EndpointModalProps) {
  const methodId = useId();
  const pathId = useId();
  const nameId = useId();
  const folderId = useId();
  const newFolderId = useId();

  const [createType, setCreateType] = useState<'endpoint' | 'folder'>('endpoint');
  const [newFolderName, setNewFolderName] = useState('');
  const [folder, setFolder] = useState('');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [epPath, setEpPath] = useState('/users');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setCreateType('endpoint');
    setNewFolderName('');
    setFolder(initial?.folder ?? defaultFolder);
    setMethod(initial?.method ?? 'GET');
    setEpPath(initial?.path ?? '/');
    setName(initial?.name ?? '');
    setError('');
  }, [open, initial, defaultFolder]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!initial && createType === 'folder') {
      if (!newFolderName.trim()) {
        setError('Folder name is required.');
        return;
      }
      setSaving(true);
      try {
        await onCreateFolder?.(newFolderName.trim());
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create folder');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!epPath.trim()) {
      setError('Endpoint path is required.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        folder: folder.trim(),
        method,
        path: epPath.trim().startsWith('/') ? epPath.trim() : `/${epPath.trim()}`,
        name: name.trim() || `${method} ${epPath.trim()}`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save endpoint');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      title={
        initial
          ? 'Edit Endpoint'
          : createType === 'folder'
            ? 'New Folder'
            : 'New Mock Endpoint'
      }
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        {!initial && onCreateFolder && (
          <SegmentedControl
            value={createType}
            onChange={(val) => {
              setCreateType(val);
              setError('');
            }}
            fullWidth
            options={[
              {
                value: 'endpoint',
                label: (
                  <>
                    <Layers className="h-3.5 w-3.5 text-[#247BA0]" />
                    Add Endpoint
                  </>
                ),
              },
              {
                value: 'folder',
                label: (
                  <>
                    <FolderPlus className="h-3.5 w-3.5 text-[#247BA0]" />
                    Add Folder
                  </>
                ),
              },
            ]}
          />
        )}

        {error && (
          <div className="rounded-lg border border-[#F25F5C]/35 bg-[#F25F5C]/10 px-3 py-2 text-xs text-[#B8322F]">
            {error}
          </div>
        )}

        {!initial && createType === 'folder' ? (
          <div>
            <label
              htmlFor={newFolderId}
              className="mb-1.5 block text-xs font-medium text-[#50514F]"
            >
              Folder Name
            </label>
            <Input
              id={newFolderId}
              type="text"
              required
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Payments, Auth, Webhooks"
              className="w-full py-2 text-sm"
            />
          </div>
        ) : (
          <>
            <div>
              <label htmlFor={folderId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
                Folder / Category (optional)
              </label>
              <Input
                id={folderId}
                type="text"
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                placeholder="e.g. Users, Orders, Auth"
                className="w-full py-2 text-sm"
              />
              {existingFolders.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-[#50514F]/60">Existing:</span>
                  {existingFolders.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFolder(f)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                        folder === f
                          ? 'bg-[#247BA0] text-white'
                          : 'bg-[#EBECEB] text-[#50514F] hover:bg-[#E0E1DF]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor={methodId}
                  className="mb-1.5 block text-xs font-medium text-[#50514F]"
                >
                  Method
                </label>
                <Dropdown
                  id={methodId}
                  value={method}
                  onChange={(val) => setMethod(val as HttpMethod)}
                  className="w-full"
                  triggerClassName="py-2 font-mono text-sm"
                  options={METHODS.map((m) => ({ value: m, label: m }))}
                />
              </div>

              <div className="col-span-2">
                <label htmlFor={pathId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
                  Path
                </label>
                <Input
                  id={pathId}
                  type="text"
                  required
                  autoFocus
                  value={epPath}
                  onChange={(e) => setEpPath(e.target.value)}
                  placeholder="/users/:id or /orders"
                  className="w-full py-2 font-mono text-sm"
                />
              </div>
            </div>

            <p className="text-[11px] text-[#50514F]/70">
              Supports path params like{' '}
              <code className="rounded bg-[#F3F1EC] px-1 py-0.5 text-[#247BA0]">/users/:id</code> and
              wildcards like{' '}
              <code className="rounded bg-[#F3F1EC] px-1 py-0.5 text-[#247BA0]">/files/*</code>.
            </p>

            <div>
              <label htmlFor={nameId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
                Label (optional)
              </label>
              <Input
                id={nameId}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Create Order"
                className="w-full py-2 text-sm"
              />
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={saving}>
            {saving
              ? 'Saving...'
              : initial
                ? 'Save Changes'
                : createType === 'folder'
                  ? 'Create Folder'
                  : 'Create Endpoint'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
