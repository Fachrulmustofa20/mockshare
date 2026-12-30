import { CheckCircle2, Download, FolderOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { downloadJsonFile } from '../utils/postman';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input } from './ui/Input';

interface ExportJsonModalProps {
  open: boolean;
  defaultFilename: string;
  data: unknown;
  onClose: () => void;
}

function splitPath(fullPath: string): { dir: string; name: string } {
  const clean = fullPath.trim();
  const sepIdx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  if (sepIdx < 0) return { dir: '', name: clean };
  return {
    dir: clean.slice(0, sepIdx) || '/',
    name: clean.slice(sepIdx + 1),
  };
}

function joinPath(dir: string, filename: string): string {
  const d = dir.trim().replace(/[\\/]+$/, '');
  const f = filename.trim().replace(/^[\\/]+/, '');
  if (!d) return f;
  const sep = d.includes('\\') && !d.includes('/') ? '\\' : '/';
  return `${d}${sep}${f}`;
}

export function ExportJsonModal({
  open,
  defaultFilename,
  data,
  onClose,
}: ExportJsonModalProps) {
  const [directory, setDirectory] = useState('');
  const [filename, setFilename] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFilename(defaultFilename || 'export.json');
    setSavedPath(null);
    setError(null);
    api
      .getDefaultExportDir()
      .then((res) => setDirectory(res.dir))
      .catch(() => setDirectory('~/Downloads'));
  }, [open, defaultFilename]);

  const handleBrowse = async () => {
    setBrowsing(true);
    setError(null);
    try {
      const cleanName = filename.trim().endsWith('.json')
        ? filename.trim()
        : `${filename.trim() || 'export'}.json`;
      const res = await api.pickExportPath(cleanName);
      if (!res.cancelled && res.filePath) {
        const parts = splitPath(res.filePath);
        if (parts.dir) setDirectory(parts.dir);
        if (parts.name) setFilename(parts.name);
      }
    } catch {
      setError('Unable to open native file picker. You can type the folder path manually.');
    } finally {
      setBrowsing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawName = filename.trim();
    if (!rawName) return;
    const finalName = rawName.endsWith('.json') ? rawName : `${rawName}.json`;
    const fullPath = joinPath(directory, finalName);

    setSaving(true);
    setError(null);
    try {
      const json = JSON.stringify(data, null, 2);
      const res = await api.saveExportFile(fullPath, json);
      setSavedPath(res.path);
    } catch {
      // Fallback to browser download if local filesystem write is not available
      downloadJsonFile(finalName, data);
      setSavedPath(finalName);
    } finally {
      setSaving(false);
    }
  };

  const previewPath = joinPath(
    directory,
    filename.trim()
      ? filename.trim().endsWith('.json')
        ? filename.trim()
        : `${filename.trim()}.json`
      : 'export.json'
  );

  return (
    <ModalDialog open={open} onClose={onClose} title="Export JSON" maxWidthClass="max-w-md">
      {savedPath ? (
        <div className="space-y-4 p-6">
          <div className="flex items-start gap-3 rounded-xl border border-[#70C1B3]/45 bg-[#70C1B3]/12 p-4">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#265C53]" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-semibold text-[#265C53]">
                JSON exported successfully
              </div>
              <div className="break-all font-mono text-[11px] text-[#50514F]">{savedPath}</div>
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="primary" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4 p-6">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">File Name</label>
            <Input
              autoFocus
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder="collection.postman_collection.json"
              className="w-full font-mono text-xs"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
              Save Location
            </label>
            <div className="flex items-center gap-2">
              <Input
                value={directory}
                onChange={(e) => setDirectory(e.target.value)}
                placeholder="~/Downloads"
                className="flex-1 font-mono text-xs"
                required
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleBrowse}
                disabled={browsing}
                title="Choose save location"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#247BA0]" />
                {browsing ? 'Opening...' : 'Browse'}
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-[#EFECE6] bg-[#FAF9F6] px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#50514F]/55">
              Output Path
            </div>
            <div className="mt-0.5 break-all font-mono text-[11px] text-[#247BA0]">
              {previewPath}
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-[#F25F5C]/30 bg-[#F25F5C]/10 px-3 py-2 text-xs text-[#B8322F]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={saving || !filename.trim() || !directory.trim()}
            >
              <Download className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save JSON'}
            </Button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
