import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import type { Endpoint, Project } from '../types';
import { Button } from './ui/Button';
import { CodeEditor } from './ui/CodeEditor';
import { ModalDialog } from './ui/Dialog';
import { Dropdown } from './ui/Dropdown';
import { KeyValueList, type KeyValueRow } from './ui/KeyValueList';
import { SegmentedControl } from './ui/SegmentedControl';

type BodyMode = 'none' | 'json' | 'text' | 'urlencoded';

interface TryItModalProps {
  open: boolean;
  project: Project | null;
  endpoint: Endpoint | null;
  onClose: () => void;
}

export function TryItModal({ open, project, endpoint, onClose }: TryItModalProps) {
  const [method, setMethod] = useState('GET');
  const [pathInput, setPathInput] = useState('/');
  const [headers, setHeaders] = useState<KeyValueRow[]>([
    { key: 'Content-Type', value: 'application/json' },
  ]);
  const [bodyMode, setBodyMode] = useState<BodyMode>('json');
  const [body, setBody] = useState('');
  const [formRows, setFormRows] = useState<KeyValueRow[]>([{ key: '', value: '' }]);
  const [jsonError, setJsonError] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{
    status: number;
    durationMs: number;
    headers: Record<string, string>;
    body: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const m = endpoint?.method === 'ANY' ? 'POST' : endpoint?.method ?? 'GET';
    const hasBody = m !== 'GET';
    setMethod(m);
    setPathInput(endpoint?.path.replace(/:([a-zA-Z0-9_]+)/g, '123') ?? '/');
    setBodyMode(hasBody ? 'json' : 'none');
    setBody(hasBody ? '{\n  "item": "LAPTOP"\n}' : '');
    setFormRows([{ key: '', value: '' }]);
    setJsonError('');
    setResult(null);
  }, [open, endpoint]);

  const handleBodyModeChange = (mode: BodyMode) => {
    setBodyMode(mode);
    setJsonError('');
    setHeaders((prev) => {
      const filtered = prev.filter((h) => h.key.toLowerCase() !== 'content-type');
      if (mode === 'json') return [{ key: 'Content-Type', value: 'application/json' }, ...filtered];
      if (mode === 'text') return [{ key: 'Content-Type', value: 'text/plain' }, ...filtered];
      if (mode === 'urlencoded')
        return [{ key: 'Content-Type', value: 'application/x-www-form-urlencoded' }, ...filtered];
      return filtered;
    });
  };

  const formatJson = () => {
    try {
      const parsed = JSON.parse(body);
      setBody(JSON.stringify(parsed, null, 2));
      setJsonError('');
    } catch {
      setJsonError('Invalid JSON syntax');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;
    if (bodyMode === 'json' && body.trim()) {
      try {
        JSON.parse(body);
        setJsonError('');
      } catch {
        setJsonError('Invalid JSON syntax');
        return;
      }
    }

    setSending(true);
    const start = performance.now();
    try {
      const cleanPath = pathInput.startsWith('/') ? pathInput : `/${pathInput}`;
      const url = `/m/${project.slug}${cleanPath}`;
      const reqHeaders: Record<string, string> = {};
      for (const h of headers) {
        if (h.key.trim()) reqHeaders[h.key.trim()] = h.value;
      }

      let finalBody: string | undefined;
      if (method !== 'GET' && method !== 'HEAD' && bodyMode !== 'none') {
        if (bodyMode === 'urlencoded') {
          const params = new URLSearchParams();
          for (const row of formRows) {
            if (row.key.trim()) params.append(row.key.trim(), row.value);
          }
          finalBody = params.toString();
        } else {
          finalBody = body;
        }
      }

      const res = await fetch(url, {
        method,
        headers: reqHeaders,
        body: finalBody,
      });

      const respHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        respHeaders[k] = v;
      });
      const respText = await res.text();
      setResult({
        status: res.status,
        durationMs: Math.round(performance.now() - start),
        headers: respHeaders,
        body: respText,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      title="Test Mock Endpoint"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSend} className="max-h-[80vh] space-y-4 overflow-y-auto p-6">
        <div className="flex gap-2">
          <Dropdown
            value={method}
            onChange={setMethod}
            ariaLabel="HTTP Method"
            triggerClassName="py-2 font-mono font-medium min-w-[90px]"
            options={['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({
              value: m,
              label: m,
            }))}
          />
          <div className="flex flex-1 items-center overflow-hidden rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] focus-within:border-[#247BA0] focus-within:bg-white">
            <span className="border-r border-[#E7E5E0] bg-[#F1EFEA] px-2.5 py-2 font-mono text-xs text-[#50514F]/70">
              /m/{project?.slug}
            </span>
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="/orders?include=secrets"
              className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-[#50514F] focus:outline-none"
            />
          </div>
          <Button type="submit" variant="success" size="md" disabled={sending}>
            <Play className="h-3.5 w-3.5" />
            {sending ? 'Sending...' : 'Send'}
          </Button>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium text-[#44403C]">Request Headers</span>
          <KeyValueList
            rows={headers}
            onChange={setHeaders}
            keyPlaceholder="Header"
            valuePlaceholder="Value"
            addLabel="Add Header"
          />
        </div>

        {method !== 'GET' && method !== 'HEAD' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="text-xs font-medium text-[#44403C]">Body</span>
                <SegmentedControl
                  value={bodyMode}
                  onChange={handleBodyModeChange}
                  options={[
                    { value: 'none', label: 'none' },
                    { value: 'json', label: 'JSON' },
                    { value: 'text', label: 'raw (Text)' },
                    { value: 'urlencoded', label: 'x-www-form-urlencoded' },
                  ]}
                />
              </div>
            </div>

            {bodyMode === 'none' && (
              <p className="rounded-lg border border-dashed border-[#E2DFD7] bg-[#FAF9F6] px-3 py-2.5 text-center text-xs text-[#78716C]">
                This request does not have a body.
              </p>
            )}

            {(bodyMode === 'json' || bodyMode === 'text') && (
              <CodeEditor
                rows={5}
                value={body}
                onChange={(val) => {
                  setBody(val);
                  if (jsonError) setJsonError('');
                }}
                placeholder={bodyMode === 'json' ? '{\n  "key": "value"\n}' : 'Plain text payload...'}
                error={jsonError}
                onFormatJson={bodyMode === 'json' ? formatJson : undefined}
              />
            )}

            {bodyMode === 'urlencoded' && (
              <KeyValueList
                rows={formRows}
                onChange={setFormRows}
                keyPlaceholder="Key"
                valuePlaceholder="Value"
                addLabel="Add Field"
              />
            )}
          </div>
        )}

        {result && (
          <div className="space-y-2.5 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-4">
            <div className="flex items-center justify-between text-xs">
              <span
                className={`rounded-md border px-2 py-0.5 font-mono font-semibold tabular-nums ${
                  result.status >= 500
                    ? 'border-[#F25F5C]/35 bg-[#F25F5C]/12 text-[#B8322F]'
                    : result.status >= 400
                      ? 'border-[#FFE066] bg-[#FFE066]/35 text-[#6E590B]'
                      : 'border-[#70C1B3]/45 bg-[#70C1B3]/20 text-[#265C53]'
                }`}
              >
                {result.status}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#50514F]/70">
                {result.durationMs}ms · Rule: {result.headers['x-mockshare-rule'] ?? 'none'}
              </span>
            </div>
            <pre className="max-h-52 overflow-auto rounded-lg border border-[#E7E5E0] bg-white p-3 font-mono text-xs leading-relaxed text-[#292524]">
              {result.body || '(empty)'}
            </pre>
          </div>
        )}
      </form>
    </ModalDialog>
  );
}
