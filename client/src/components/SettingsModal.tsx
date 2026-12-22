import { Loader2, Server } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input } from './ui/Input';

interface SettingsModalProps {
  open: boolean;
  activeProjectSlug?: string;
  onClose: () => void;
}

export function SettingsModal({ open, activeProjectSlug, onClose }: SettingsModalProps) {
  const portId = useId();
  const [portInput, setPortInput] = useState('4783');
  const [currentPort, setCurrentPort] = useState<number>(4783);
  const [isDesktop, setIsDesktop] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
    setLoading(true);
    api
      .getSettings()
      .then((res) => {
        setPortInput(String(res.port));
        setCurrentPort(res.port);
        setIsDesktop(res.isDesktop);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load settings');
      })
      .finally(() => setLoading(false));
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(portInput);
    if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) {
      setError('Port must be a number between 1024 and 65535.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await api.updateSettings({ port: parsed, guideSeen: true });
      setCurrentPort(res.port);

      if (res.isDesktop) {
        setNotice(`Port updated to ${res.port}. Reloading desktop app...`);
        setTimeout(() => {
          onClose();
        }, 400);
      } else if (window.location.port === String(currentPort)) {
        setNotice(`Port updated to ${res.port}. Redirecting...`);
        setTimeout(() => {
          window.location.href = res.redirectUrl;
        }, 350);
      } else {
        setNotice(
          `Port updated to ${res.port} (saved to server/.env & vite.config.ts). Refreshing...`
        );
        setTimeout(() => {
          window.location.reload();
        }, 600);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update port');
    } finally {
      setSaving(false);
    }
  };

  const previewPort = Number(portInput) || currentPort;

  return (
    <ModalDialog open={open} title="Server Port Settings" onClose={onClose} maxWidthClass="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        <div className="flex items-center justify-between rounded-xl border border-[#E0E1DF] bg-[#FAF9F6] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#247BA0]" />
            <span className="text-xs font-medium text-[#50514F]">Runtime Mode</span>
          </div>
          <span className="rounded-md bg-[#247BA0]/12 px-2 py-0.5 text-[11px] font-medium text-[#247BA0]">
            {isDesktop ? 'macOS Desktop' : 'Web Server'}
          </span>
        </div>

        {error && (
          <div className="rounded-lg border border-[#F25F5C]/35 bg-[#F25F5C]/10 px-3 py-2 text-xs text-[#B8322F]">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-lg border border-[#70C1B3]/50 bg-[#70C1B3]/20 px-3 py-2 text-xs text-[#265C53]">
            {notice}
          </div>
        )}

        <div>
          <label htmlFor={portId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Mock Server Port (1024 – 65535)
          </label>
          <Input
            id={portId}
            type="number"
            min={1024}
            max={65535}
            required
            disabled={loading || saving}
            value={portInput}
            onChange={(e) => setPortInput(e.target.value)}
            className="w-full py-2 font-mono text-sm tabular-nums"
          />
          <p className="mt-1.5 text-[11px] text-[#50514F]/70">
            Mock Base URL:{' '}
            <code className="rounded bg-[#F3F1EC] px-1.5 py-0.5 text-[#247BA0]">
              http://localhost:{previewPort}/m/{activeProjectSlug || 'project'}
            </code>
          </p>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="md" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={loading || saving}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {saving ? 'Applying...' : 'Save & Apply'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
