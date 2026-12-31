import { ArrowRightLeft, Bot, Check, Copy, Database, Loader2, Server } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Dropdown } from './ui/Dropdown';
import { Input } from './ui/Input';
import { SegmentedControl } from './ui/SegmentedControl';

interface SettingsModalProps {
  open: boolean;
  activeProjectSlug?: string;
  onClose: () => void;
}

export function SettingsModal({ open, activeProjectSlug, onClose }: SettingsModalProps) {
  const portId = useId();
  const passthroughId = useId();
  const [portInput, setPortInput] = useState('4783');
  const [defaultPassthroughUrl, setDefaultPassthroughUrl] = useState('');
  const [logStorageMode, setLogStorageMode] = useState<'sqlite' | 'memory'>('sqlite');
  const [logMaxCount, setLogMaxCount] = useState('500');
  const [logRetentionDays, setLogRetentionDays] = useState('0');
  const [currentPort, setCurrentPort] = useState<number>(4783);
  const [isDesktop, setIsDesktop] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedMcp, setCopiedMcp] = useState(false);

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
        setDefaultPassthroughUrl(res.defaultPassthroughUrl ?? '');
        setLogStorageMode(res.logStorageMode === 'memory' ? 'memory' : 'sqlite');
        setLogMaxCount(String(res.logMaxCount ?? 500));
        setLogRetentionDays(String(res.logRetentionDays ?? 0));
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

    const trimmedUrl = defaultPassthroughUrl.trim().replace(/\/+$/, '');
    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      setError('Default Pass-through URL must start with http:// or https://');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const portChanged = parsed !== currentPort;
      const res = await api.updateSettings({
        port: parsed,
        defaultPassthroughUrl: trimmedUrl,
        logStorageMode,
        logMaxCount: Number(logMaxCount) || 500,
        logRetentionDays: Number(logRetentionDays) || 0,
        guideSeen: true,
      });
      setCurrentPort(res.port);

      if (!portChanged) {
        setNotice('Settings saved.');
        setTimeout(() => {
          onClose();
        }, 450);
        return;
      }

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
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  };

  const previewPort = Number(portInput) || currentPort;

  return (
    <ModalDialog open={open} title="App Settings" onClose={onClose} maxWidthClass="max-w-md">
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

        <div className="border-t border-[#EFECE6] pt-4">
          <label
            htmlFor={passthroughId}
            className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#50514F]"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-[#247BA0]" />
            Default Pass-through URL (optional)
          </label>
          <Input
            id={passthroughId}
            type="url"
            disabled={loading || saving}
            value={defaultPassthroughUrl}
            onChange={(e) => setDefaultPassthroughUrl(e.target.value)}
            placeholder="https://api.staging.example.com"
            className="w-full py-2 font-mono text-xs"
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-[#50514F]/70">
            Requests that do not match any mapped endpoint (and Pass-through endpoints without a
            project URL) will automatically pass through here.
          </p>
        </div>

        <div className="space-y-3 border-t border-[#EFECE6] pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#50514F]">
              <Database className="h-3.5 w-3.5 text-[#247BA0]" />
              Live Logs Storage
            </span>
            <SegmentedControl
              value={logStorageMode}
              onChange={(v) => setLogStorageMode(v)}
              options={[
                { value: 'sqlite', label: 'SQLite' },
                { value: 'memory', label: 'In-Memory' },
              ]}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#50514F]/80">
                Max Logs Kept
              </label>
              <Dropdown
                ariaLabel="Max Logs Kept"
                value={logMaxCount}
                onChange={setLogMaxCount}
                className="w-full"
                triggerClassName="w-full bg-white text-xs"
                options={[
                  { value: '100', label: '100 logs' },
                  { value: '200', label: '200 logs' },
                  { value: '500', label: '500 logs' },
                  { value: '1000', label: '1000 logs' },
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#50514F]/80">
                Auto-Retention
              </label>
              <Dropdown
                ariaLabel="Auto-Retention"
                value={logRetentionDays}
                onChange={setLogRetentionDays}
                disabled={logStorageMode === 'memory'}
                className="w-full"
                triggerClassName="w-full bg-white text-xs"
                options={[
                  { value: '0', label: 'By max count' },
                  { value: '1', label: '1 day' },
                  { value: '3', label: '3 days' },
                  { value: '7', label: '7 days' },
                  { value: '30', label: '30 days' },
                ]}
              />
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-[#50514F]/70">
            {logStorageMode === 'memory'
              ? 'In-Memory mode keeps logs in RAM only and clears automatically when the app closes.'
              : 'SQLite mode persists logs up to the limit/retention above (bodies > 64 KB are truncated, and Clear reclaims disk space).'}
          </p>
        </div>

        <div className="space-y-2 border-t border-[#EFECE6] pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#50514F]">
              <Bot className="h-3.5 w-3.5 text-[#247BA0]" />
              AI / MCP Server (Streamable HTTP)
            </span>
            <button
              type="button"
              onClick={async () => {
                const mcpConfig = JSON.stringify(
                  {
                    mcpServers: {
                      mockshare: {
                        url: `http://localhost:${previewPort}/mcp`,
                      },
                    },
                  },
                  null,
                  2
                );
                try {
                  await navigator.clipboard.writeText(mcpConfig);
                  setCopiedMcp(true);
                  setTimeout(() => setCopiedMcp(false), 1800);
                } catch {
                  // Ignore clipboard errors
                }
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#E0E1DF] bg-[#FAF9F6] px-2 py-1 text-[11px] font-medium text-[#50514F] transition hover:bg-[#EFECE6]"
            >
              {copiedMcp ? (
                <>
                  <Check className="h-3 w-3 text-[#70C1B3]" />
                  Copied Config
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3 text-[#247BA0]" />
                  Copy MCP Config
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-[#50514F]/70">
            Connect AI assistants (Antigravity, Cursor, Claude) to{' '}
            <code className="rounded bg-[#F3F1EC] px-1.5 py-0.5 text-[#247BA0]">
              http://localhost:{previewPort}/mcp
            </code>{' '}
            to manage mocks, rules, HTTP requests, and inspect live logs.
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
