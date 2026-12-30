import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowUpRight, Layers, Pause, Play, Send, Trash2 } from 'lucide-react';
import type { RequestLog } from '../types';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';
import { JsonCodeViewer } from './ui/JsonCode';
import { ResizeHandle } from './ui/ResizeHandle';

function isPassthroughLog(log: RequestLog): boolean {
  const name = log.ruleName ?? '';
  return name.startsWith('Pass-through') || name.startsWith('Default Pass-through');
}

function ModeBadge({
  source,
  isPassthrough,
}: {
  source: 'mock' | 'http_client';
  isPassthrough: boolean;
}) {
  if (source === 'http_client') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#247BA0]/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#247BA0]">
        <Send className="h-2.5 w-2.5" />
        HTTP Client
      </span>
    );
  }
  return isPassthrough ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#247BA0]/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#247BA0]">
      <ArrowUpRight className="h-2.5 w-2.5" />
      Pass-through
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#50514F]/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#50514F]">
      <Layers className="h-2.5 w-2.5" />
      Mock
    </span>
  );
}

interface LiveLogsPanelProps {
  projectId: string;
  source: 'mock' | 'http_client';
  initialLogs: RequestLog[];
  onClearLogs: () => Promise<void>;
}

export function LiveLogsPanel({
  projectId,
  source,
  initialLogs,
  onClearLogs,
}: LiveLogsPanelProps) {
  const [logs, setLogs] = useState<RequestLog[]>(initialLogs);
  const [selectedLog, setSelectedLog] = useState<RequestLog | null>(null);
  const [paused, setPaused] = useState(false);
  const [listWidthPct, setListWidthPct] = useState(42);
  const splitRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLogs(initialLogs);
    setSelectedLog(initialLogs[0] ?? null);
  }, [initialLogs]);

  useEffect(() => {
    if (!projectId || paused) return;

    const evtSource = new EventSource(`/api/projects/${projectId}/logs/stream?source=${source}`);
    evtSource.addEventListener('log', (event) => {
      try {
        const entry = JSON.parse((event as MessageEvent).data) as RequestLog;
        if ((entry.source ?? 'mock') !== source) return;
        setLogs((prev) => [entry, ...prev].slice(0, 200));
        setSelectedLog((prev) => prev ?? entry);
      } catch {
        // Ignore parse error
      }
    });

    return () => {
      evtSource.close();
    };
  }, [projectId, paused, source]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <div className="flex items-center justify-between border-b border-[#EFECE6] px-6 py-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2 w-2 rounded-full ${paused ? 'bg-[#50514F]/35' : 'bg-[#70C1B3]'}`}
            aria-hidden="true"
          />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#50514F]">
            {source === 'http_client' ? 'HTTP Client Live Logs' : 'MockShare Live Logs'} ({logs.length})
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="xs" onClick={() => setPaused((p) => !p)}>
            {paused ? (
              <Play className="h-3 w-3 text-[#70C1B3]" />
            ) : (
              <Pause className="h-3 w-3 text-[#6E590B]" />
            )}
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            variant="danger"
            size="xs"
            onClick={async () => {
              await onClearLogs();
              setLogs([]);
              setSelectedLog(null);
            }}
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </Button>
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-[#78716C]">
          <Activity className="mb-2.5 h-7 w-7 opacity-35" />
          <p className="text-sm font-medium text-[#44403C]">
            {source === 'http_client'
              ? 'Waiting for HTTP Client requests'
              : 'Waiting for incoming mock requests'}
          </p>
          <p className="mt-1 text-xs text-[#78716C]">
            {source === 'http_client'
              ? 'Send a request from HTTP Client to inspect it live.'
              : "Send a request to your project's shareable URL to inspect it live."}
          </p>
        </div>
      ) : (
        <div ref={splitRef} className="flex flex-1 flex-col overflow-hidden lg:flex-row">
          {/* Log List */}
          <div
            style={{ '--logs-list-width': `${listWidthPct}%` } as React.CSSProperties}
            className="max-h-64 shrink-0 overflow-y-auto border-b border-[#EFECE6] lg:max-h-none lg:w-[var(--logs-list-width)] lg:border-b-0"
          >
            {logs.map((log) => {
              const active = selectedLog?.id === log.id;
              const passthrough = isPassthroughLog(log);
              const statusColor =
                log.responseStatus >= 500
                  ? 'text-[#F25F5C]'
                  : log.responseStatus >= 400
                    ? 'text-[#6E590B]'
                    : 'text-[#265C53]';

              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setSelectedLog(log)}
                  className={`flex w-full items-center justify-between gap-2 border-b border-[#F3F1EC] px-5 py-3 text-left transition ${
                    active ? 'bg-[#F3F1EC]' : 'hover:bg-[#FAF9F6]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <MethodBadge method={log.method} />
                      <span className="truncate font-mono text-xs text-[#1C1917]">{log.fullUrl}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-[#78716C]">
                      <ModeBadge source={source} isPassthrough={passthrough} />
                      <span className="truncate">
                        {log.matched
                          ? (log.ruleName ?? 'Matched')
                          : source === 'http_client'
                            ? (log.ruleName ?? 'Request Failed')
                            : passthrough
                              ? (log.ruleName ?? 'Pass-through Failed')
                              : 'Unmatched (404)'}
                      </span>
                      <span>·</span>
                      <span className="shrink-0 tabular-nums">
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`font-mono text-xs font-semibold tabular-nums ${statusColor}`}>
                      {log.responseStatus}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-[#A8A29E]">
                      {log.durationMs}ms
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Log Details */}
          <ResizeHandle
            containerRef={splitRef}
            minPct={24}
            maxPct={68}
            breakpoint="lg"
            onResize={setListWidthPct}
          />
          <div className="min-w-0 flex-1 overflow-y-auto bg-[#FCFBF9] p-6">
            {selectedLog ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE6] pb-3.5">
                  <div className="flex items-center gap-2">
                    <MethodBadge method={selectedLog.method} />
                    <code className="font-mono text-xs text-[#1C1917]">{selectedLog.fullUrl}</code>
                    <ModeBadge source={source} isPassthrough={isPassthroughLog(selectedLog)} />
                  </div>
                  <div className="flex items-center gap-3 text-xs tabular-nums">
                    <span className="font-mono text-[#44403C]">
                      Status: <strong>{selectedLog.responseStatus}</strong>
                    </span>
                    <span className="font-mono text-[#78716C]">
                      {selectedLog.durationMs}ms
                      {selectedLog.delayMs > 0 && ` (delay: ${selectedLog.delayMs}ms)`}
                    </span>
                  </div>
                </div>

                <div>
                  <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                    Request Headers
                  </h4>
                  <JsonCodeViewer
                    value={JSON.stringify(selectedLog.requestHeaders, null, 2)}
                    pretty
                    emptyText="{}"
                    className="max-h-40"
                  />
                </div>

                {Object.keys(selectedLog.requestQuery).length > 0 && (
                  <div>
                    <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                      Query Parameters
                    </h4>
                    <JsonCodeViewer
                      value={JSON.stringify(selectedLog.requestQuery, null, 2)}
                      pretty
                      emptyText="{}"
                      className="max-h-32"
                    />
                  </div>
                )}

                {selectedLog.requestBody && (
                  <div>
                    <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                      Request Body
                    </h4>
                    <JsonCodeViewer
                      value={selectedLog.requestBody}
                      pretty
                      emptyText="(empty)"
                      className="max-h-52"
                    />
                  </div>
                )}

                <div>
                  <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                    Response Body
                  </h4>
                  <JsonCodeViewer
                    value={selectedLog.responseBody || ''}
                    pretty
                    emptyText="(empty)"
                    className="max-h-60"
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#78716C]">Select a log entry to inspect details.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
