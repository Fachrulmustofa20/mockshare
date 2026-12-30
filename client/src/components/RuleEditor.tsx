import { useEffect, useRef, useState } from 'react';
import { Clock, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import type {
  BodyCondition,
  HeaderCondition,
  QueryCondition,
  ResponseRule,
} from '../types';
import { ConditionRow } from './ConditionRow';
import { DefaultFallbackToggle } from './DefaultFallbackToggle';
import { RulePriorityControl } from './RulePriorityControl';
import { Button } from './ui/Button';
import { CodeEditor } from './ui/CodeEditor';
import { Input } from './ui/Input';
import { KeyValueList } from './ui/KeyValueList';
import { LoadingOverlay } from './ui/LoadingOverlay';
import { SegmentedControl } from './ui/SegmentedControl';

interface RuleEditorProps {
  rule: ResponseRule;
  onSave: (ruleId: string, patch: Partial<ResponseRule>) => Promise<void>;
  onDelete: (ruleId: string) => Promise<void> | void;
  onDraftChange?: (ruleId: string, patch: Partial<ResponseRule> | null) => void;
}

const STATUS_PRESETS = [200, 201, 204, 400, 401, 404, 409, 500];

function conditionsToJsonText(conditions: BodyCondition[]): string {
  const valid = conditions.filter((c) => c.path && c.path !== '$raw');
  if (valid.length === 0) return '{\n  \n}';
  const root: Record<string, unknown> = {};
  for (const c of valid) {
    const parts = c.path.split('.').filter(Boolean);
    let curr: Record<string, unknown> = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts[i];
      if (typeof curr[key] !== 'object' || curr[key] === null) {
        curr[key] = {};
      }
      curr = curr[key] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1];
    if (last) {
      if (c.value === 'true') curr[last] = true;
      else if (c.value === 'false') curr[last] = false;
      else if (c.value !== '' && !Number.isNaN(Number(c.value))) curr[last] = Number(c.value);
      else curr[last] = c.value;
    }
  }
  return JSON.stringify(root, null, 2);
}

function jsonToConditions(obj: unknown, prefix = ''): BodyCondition[] {
  if (obj === null || typeof obj !== 'object') {
    return prefix ? [{ path: prefix, operator: 'equals', value: String(obj) }] : [];
  }
  const result: BodyCondition[] = [];
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => {
      result.push(...jsonToConditions(item, prefix ? `${prefix}.${idx}` : String(idx)));
    });
  } else {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const nextPath = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v === 'object') {
        result.push(...jsonToConditions(v, nextPath));
      } else {
        result.push({ path: nextPath, operator: 'equals', value: String(v) });
      }
    }
  }
  return result;
}

export function RuleEditor({ rule, onSave, onDelete, onDraftChange }: RuleEditorProps) {
  const [name, setName] = useState(rule.name);
  const [priority, setPriority] = useState(rule.priority);
  const [isDefault, setIsDefault] = useState(rule.isDefault);
  const [matchMode, setMatchMode] = useState<'all' | 'any'>(rule.matchMode);
  const [matchHeaders, setMatchHeaders] = useState<HeaderCondition[]>(rule.matchHeaders);
  const [matchQuery, setMatchQuery] = useState<QueryCondition[]>(rule.matchQuery);
  const [matchBody, setMatchBody] = useState<BodyCondition[]>(rule.matchBody);
  const [statusCode, setStatusCode] = useState(rule.statusCode);
  const [headerRows, setHeaderRows] = useState<{ key: string; value: string }[]>([]);
  const [responseBody, setResponseBody] = useState(rule.responseBody);
  const [delayEnabled, setDelayEnabled] = useState(rule.delayEnabled);
  const [delayMs, setDelayMs] = useState(rule.delayMs);

  const [matchTab, setMatchTab] = useState<'headers' | 'query' | 'body'>('headers');
  const [bodyInputMode, setBodyInputMode] = useState<'json' | 'rules'>('json');
  const [bodyJsonText, setBodyJsonText] = useState('{}');
  const [bodyJsonError, setBodyJsonError] = useState('');
  const [respTab, setRespTab] = useState<'body' | 'headers'>('body');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setName(rule.name);
    setPriority(rule.priority);
    setIsDefault(rule.isDefault);
    setMatchMode(rule.matchMode);
    setMatchHeaders(rule.matchHeaders);
    setMatchQuery(rule.matchQuery);
    setMatchBody(rule.matchBody);
    const hasNonEquals = rule.matchBody.some((c) => c.operator !== 'equals' || c.path === '$raw');
    setBodyInputMode(hasNonEquals ? 'rules' : 'json');
    setBodyJsonText(conditionsToJsonText(rule.matchBody));
    setBodyJsonError('');
    setStatusCode(rule.statusCode);
    setHeaderRows(
      Object.entries(rule.responseHeaders).map(([key, value]) => ({ key, value }))
    );
    setResponseBody(rule.responseBody);
    setDelayEnabled(rule.delayEnabled);
    setDelayMs(rule.delayMs);
    setSavedNotice(false);
    onDraftChange?.(rule.id, null);
  }, [rule, onDraftChange]);

  const buildPatch = (): Partial<ResponseRule> => {
    const responseHeaders: Record<string, string> = {};
    for (const row of headerRows) {
      if (row.key.trim()) {
        responseHeaders[row.key.trim()] = row.value;
      }
    }
    return {
      name: name.trim() || 'Untitled Rule',
      priority: Number(priority) || 1,
      isDefault,
      matchMode,
      matchHeaders: matchHeaders.filter((c) => c.key.trim()),
      matchQuery: matchQuery.filter((c) => c.key.trim()),
      matchBody: matchBody.filter((c) => c.path.trim()),
      statusCode: Number(statusCode) || 200,
      responseHeaders,
      responseBody,
      delayEnabled,
      delayMs: delayEnabled ? Math.max(0, Math.min(30000, Number(delayMs) || 0)) : 0,
    };
  };

  useEffect(() => {
    if (!onDraftChange) return;
    onDraftChange(rule.id, buildPatch());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    name,
    priority,
    isDefault,
    matchMode,
    matchHeaders,
    matchQuery,
    matchBody,
    statusCode,
    headerRows,
    responseBody,
    delayEnabled,
    delayMs,
  ]);

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSave(rule.id, buildPatch());
      onDraftChange?.(rule.id, null);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;
  const savingRef = useRef(saving);
  savingRef.current = saving;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!savingRef.current) {
          void handleSaveRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const totalConditions = matchHeaders.length + matchQuery.length + matchBody.length;

  return (
    <div data-tour="rule-editor" className="relative flex h-full flex-col bg-white">
      <LoadingOverlay visible={saving} label="Saving rule..." />
      {/* Rule Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE6] px-6 py-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Input
            type="text"
            aria-label="Rule name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-w-0 flex-1 border-transparent text-sm font-medium hover:border-[#E2DFD7]"
          />
          <DefaultFallbackToggle checked={isDefault} onChange={setIsDefault} />
          {!isDefault && (
            <RulePriorityControl priority={priority} onChange={setPriority} />
          )}
        </div>

        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="rounded-md bg-[#70C1B3]/25 px-2 py-1 text-[11px] font-medium text-[#265C53]">
              Saved
            </span>
          )}
          <Button variant="danger" size="sm" onClick={() => onDelete(rule.id)} title="Delete rule">
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
          <Button variant="primary" size="sm" onClick={handleSave} disabled={saving}>
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {saving ? 'Saving...' : 'Save Rule'}
          </Button>
        </div>
      </div>

      {/* Scrollable Editor Body */}
      <div className="flex-1 divide-y divide-[#EFECE6] overflow-y-auto">
        {/* Request Matching Section */}
        <section className="px-6 py-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                Request Matching Conditions ({totalConditions})
              </h3>
              <p className="mt-0.5 text-xs text-[#78716C]">
                {isDefault
                  ? 'Default fallback rule triggers when no other conditional rule matches.'
                  : 'Match incoming request headers, query params, or JSON/raw body.'}
              </p>
            </div>

            {!isDefault && (
              <SegmentedControl
                value={matchMode}
                onChange={setMatchMode}
                options={[
                  { value: 'all', label: 'Match ALL (AND)' },
                  { value: 'any', label: 'Match ANY (OR)' },
                ]}
              />
            )}
          </div>

          {!isDefault && (
            <>
              <div className="mb-3 flex gap-4 border-b border-[#EFECE6]">
                {(
                  [
                    { id: 'headers', label: `Headers (${matchHeaders.length})` },
                    { id: 'query', label: `Query Params (${matchQuery.length})` },
                    { id: 'body', label: `Body (${matchBody.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMatchTab(tab.id)}
                    className={`border-b-2 pb-2 text-xs font-medium transition ${
                      matchTab === tab.id
                        ? 'border-[#247BA0] text-[#50514F]'
                        : 'border-transparent text-[#50514F]/65 hover:text-[#50514F]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {matchTab === 'headers' && (
                <div className="space-y-2">
                  {matchHeaders.map((cond, idx) => (
                    <ConditionRow
                      key={idx}
                      field={cond.key}
                      operator={cond.operator}
                      value={cond.value}
                      fieldPlaceholder="Header name (e.g. X-Tier)"
                      onFieldChange={(key) => {
                        const next = [...matchHeaders];
                        next[idx] = { ...cond, key };
                        setMatchHeaders(next);
                      }}
                      onOperatorChange={(operator) => {
                        const next = [...matchHeaders];
                        next[idx] = { ...cond, operator };
                        setMatchHeaders(next);
                      }}
                      onValueChange={(value) => {
                        const next = [...matchHeaders];
                        next[idx] = { ...cond, value };
                        setMatchHeaders(next);
                      }}
                      onRemove={() => setMatchHeaders(matchHeaders.filter((_, i) => i !== idx))}
                    />
                  ))}
                  <Button
                    variant="dashed"
                    size="sm"
                    onClick={() =>
                      setMatchHeaders([
                        ...matchHeaders,
                        { key: '', operator: 'equals', value: '' },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Header Condition
                  </Button>
                </div>
              )}

              {matchTab === 'query' && (
                <div className="space-y-2">
                  {matchQuery.map((cond, idx) => (
                    <ConditionRow
                      key={idx}
                      field={cond.key}
                      operator={cond.operator}
                      value={cond.value}
                      fieldPlaceholder="Query key (e.g. include)"
                      onFieldChange={(key) => {
                        const next = [...matchQuery];
                        next[idx] = { ...cond, key };
                        setMatchQuery(next);
                      }}
                      onOperatorChange={(operator) => {
                        const next = [...matchQuery];
                        next[idx] = { ...cond, operator };
                        setMatchQuery(next);
                      }}
                      onValueChange={(value) => {
                        const next = [...matchQuery];
                        next[idx] = { ...cond, value };
                        setMatchQuery(next);
                      }}
                      onRemove={() => setMatchQuery(matchQuery.filter((_, i) => i !== idx))}
                    />
                  ))}
                  <Button
                    variant="dashed"
                    size="sm"
                    onClick={() =>
                      setMatchQuery([
                        ...matchQuery,
                        { key: '', operator: 'equals', value: '' },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Query Condition
                  </Button>
                </div>
              )}

              {matchTab === 'body' && (
                <div className="space-y-3">
                  <SegmentedControl
                    value={bodyInputMode}
                    onChange={(mode) => {
                      if (mode === 'json') {
                        setBodyJsonText(conditionsToJsonText(matchBody));
                        setBodyJsonError('');
                      }
                      setBodyInputMode(mode);
                    }}
                    options={[
                      { value: 'json', label: 'JSON' },
                      { value: 'rules', label: `Field Rules (${matchBody.length})` },
                    ]}
                  />

                  {bodyInputMode === 'json' ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-[#78716C]">
                        Paste a JSON request body to match against incoming requests (leave{' '}
                        <code className="rounded bg-[#F3F1EC] px-1 py-0.5 text-[#3D5A80]">{'{}'}</code>{' '}
                        for no body condition).
                      </p>
                      <CodeEditor
                        rows={6}
                        value={bodyJsonText}
                        onChange={(text) => {
                          setBodyJsonText(text);
                          const trimmed = text.trim();
                          if (!trimmed) {
                            setMatchBody([]);
                            setBodyJsonError('');
                            return;
                          }
                          try {
                            const parsed = JSON.parse(trimmed);
                            if (typeof parsed !== 'object' || parsed === null) {
                              setBodyJsonError('Must be a JSON object');
                              return;
                            }
                            setMatchBody(jsonToConditions(parsed));
                            setBodyJsonError('');
                          } catch {
                            setBodyJsonError('Invalid JSON syntax');
                          }
                        }}
                        placeholder={'{\n  "item": "SOLD_OUT"\n}'}
                        error={bodyJsonError}
                        onFormatJson={() => {
                          try {
                            const parsed = JSON.parse(bodyJsonText);
                            setBodyJsonText(JSON.stringify(parsed, null, 2));
                            setBodyJsonError('');
                          } catch {
                            setBodyJsonError('Invalid JSON syntax');
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[11px] text-[#78716C]">
                        Use dot notation for JSON fields (e.g.{' '}
                        <code className="rounded bg-[#F3F1EC] px-1 py-0.5 text-[#3D5A80]">user.role</code> or{' '}
                        <code className="rounded bg-[#F3F1EC] px-1 py-0.5 text-[#3D5A80]">items.0.sku</code>), or{' '}
                        <code className="rounded bg-[#F3F1EC] px-1 py-0.5 text-[#3D5A80]">$raw</code> to match the raw body.
                      </p>
                      {matchBody.map((cond, idx) => (
                        <ConditionRow
                          key={idx}
                          field={cond.path}
                          operator={cond.operator}
                          value={cond.value}
                          fieldPlaceholder="JSON path or $raw"
                          onFieldChange={(p) => {
                            const next = [...matchBody];
                            next[idx] = { ...cond, path: p };
                            setMatchBody(next);
                          }}
                          onOperatorChange={(operator) => {
                            const next = [...matchBody];
                            next[idx] = { ...cond, operator };
                            setMatchBody(next);
                          }}
                          onValueChange={(value) => {
                            const next = [...matchBody];
                            next[idx] = { ...cond, value };
                            setMatchBody(next);
                          }}
                          onRemove={() => setMatchBody(matchBody.filter((_, i) => i !== idx))}
                        />
                      ))}
                      <Button
                        variant="dashed"
                        size="sm"
                        onClick={() =>
                          setMatchBody([
                            ...matchBody,
                            { path: '', operator: 'equals', value: '' },
                          ])
                        }
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Body Condition
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {/* Response Configuration Section */}
        <section className="px-6 py-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                Status
              </label>
              <Input
                type="number"
                min={100}
                max={599}
                value={statusCode}
                onChange={(e) => setStatusCode(Number(e.target.value))}
                className="w-20 font-mono font-semibold tabular-nums"
              />
              <div className="hidden flex-wrap gap-1 sm:flex">
                {STATUS_PRESETS.slice(0, 6).map((code) => (
                  <Button
                    key={code}
                    variant={statusCode === code ? 'primary' : 'ghost'}
                    size="xs"
                    onClick={() => setStatusCode(code)}
                    className={`font-mono tabular-nums ${
                      statusCode !== code ? 'bg-[#F3F1EC] text-[#57534E]' : ''
                    }`}
                  >
                    {code}
                  </Button>
                ))}
              </div>
            </div>

            {/* Response Delay / Latency (disabled by default) */}
            <div
              className={`flex items-center gap-3 rounded-lg border px-3 py-1.5 transition ${
                delayEnabled
                  ? 'border-[#FFE066] bg-[#FFE066]/25'
                  : 'border-[#E7E5E0] bg-[#FAF9F6]'
              }`}
            >
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#50514F]">
                <input
                  type="checkbox"
                  checked={delayEnabled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDelayEnabled(checked);
                    if (checked && delayMs === 0) {
                      setDelayMs(500);
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-[#D6D3CD] accent-[#50514F]"
                />
                <Clock className={`h-3.5 w-3.5 ${delayEnabled ? 'text-[#6E590B]' : 'text-[#50514F]/65'}`} />
                Simulate Delay
              </label>

              {delayEnabled && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={30000}
                    step={50}
                    value={delayMs}
                    onChange={(e) => setDelayMs(Number(e.target.value))}
                    aria-label="Delay in milliseconds"
                    className="w-20 rounded-md border border-[#FFE066] bg-white px-2 py-1 font-mono text-xs tabular-nums text-[#6E590B] focus:border-[#50514F] focus:outline-none"
                  />
                  <span className="text-[11px] text-[#6E590B]">ms</span>
                </div>
              )}
            </div>
          </div>

          <div className="mb-3 flex gap-4 border-b border-[#EFECE6]">
            {(
              [
                { id: 'body', label: 'Response Body' },
                { id: 'headers', label: `Response Headers (${headerRows.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRespTab(tab.id)}
                className={`border-b-2 pb-2 text-xs font-medium transition ${
                  respTab === tab.id
                    ? 'border-[#247BA0] text-[#50514F]'
                    : 'border-transparent text-[#50514F]/65 hover:text-[#50514F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {respTab === 'body' && (
            <CodeEditor
              rows={11}
              value={responseBody}
              onChange={setResponseBody}
              placeholder='{"message": "Hello from MockShare"}'
              onFormatJson={() => {
                try {
                  setResponseBody(JSON.stringify(JSON.parse(responseBody), null, 2));
                } catch {
                  // Leave as is if not valid JSON
                }
              }}
            />
          )}

          {respTab === 'headers' && (
            <KeyValueList
              rows={headerRows}
              onChange={setHeaderRows}
              keyPlaceholder="Header Name"
              valuePlaceholder="Header Value"
              addLabel="Add Response Header"
            />
          )}
        </section>
      </div>
    </div>
  );
}
