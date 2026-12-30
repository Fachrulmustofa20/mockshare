import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BUILTIN_ENV_DESCRIPTIONS, getEnvVarValue, isEnvVarDefined } from './EnvInput';

const JSON_TOKEN_REGEX =
  /(\{\{[^}]+\}\})|("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|([{}\[\],:])/g;

export function tryPrettyJson(raw: string): { text: string; isJson: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { text: '', isJson: false };
  try {
    const parsed = JSON.parse(trimmed);
    return { text: JSON.stringify(parsed, null, 2), isJson: true };
  } catch {
    return { text: raw, isJson: false };
  }
}

function renderTextWithSearchAndEnv(
  text: string,
  baseClass: string,
  searchQuery: string | undefined,
  envVars: Record<string, string> | undefined,
  keyPrefix: string
): ReactNode[] {
  const out: ReactNode[] = [];
  const envParts = envVars ? text.split(/(\{\{[^}]+\}\})/g) : [text];
  let counter = 0;

  const pushSearchable = (segment: string, cls: string) => {
    if (!segment) return;
    if (searchQuery && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const lower = segment.toLowerCase();
      let start = 0;
      let idx = lower.indexOf(q, start);
      if (idx >= 0) {
        while (idx >= 0) {
          if (idx > start) {
            out.push(
              cls ? (
                <span key={`${keyPrefix}-${counter++}`} className={cls}>
                  {segment.slice(start, idx)}
                </span>
              ) : (
                segment.slice(start, idx)
              )
            );
          }
          out.push(
            <mark
              key={`${keyPrefix}-m-${counter++}`}
              className="rounded-xs bg-[#FFE066] text-[#1C1917]"
            >
              {segment.slice(idx, idx + q.length)}
            </mark>
          );
          start = idx + q.length;
          idx = lower.indexOf(q, start);
        }
        if (start < segment.length) {
          out.push(
            cls ? (
              <span key={`${keyPrefix}-${counter++}`} className={cls}>
                {segment.slice(start)}
              </span>
            ) : (
              segment.slice(start)
            )
          );
        }
        return;
      }
    }
    if (cls) {
      out.push(
        <span key={`${keyPrefix}-${counter++}`} className={cls}>
          {segment}
        </span>
      );
    } else {
      out.push(segment);
    }
  };

  for (const part of envParts) {
    if (!part) continue;
    const match = envVars ? /^\{\{([^}]+)\}\}$/.exec(part) : null;
    if (match && envVars) {
      const key = match[1].trim();
      const defined = isEnvVarDefined(key, envVars);
      out.push(
        <span
          key={`${keyPrefix}-env-${counter++}`}
          data-env-key={key}
          className={
            defined
              ? 'rounded-xs bg-[#247BA0]/12 font-semibold text-[#247BA0]'
              : 'rounded-xs bg-[#F25F5C]/14 font-semibold text-[#F25F5C]'
          }
        >
          {part}
        </span>
      );
    } else {
      pushSearchable(part, baseClass);
    }
  }

  return out;
}

function highlightJsonLine(
  line: string,
  searchQuery?: string,
  envVars?: Record<string, string>
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  JSON_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = JSON_TOKEN_REGEX.exec(line)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(
        ...renderTextWithSearchAndEnv(
          line.slice(lastIdx, match.index),
          '',
          searchQuery,
          envVars,
          `p-${keyCounter++}`
        )
      );
    }

    const full = match[0];
    const envToken = match[1];
    const strToken = match[2];
    const colonAfterStr = match[3];
    const keywordToken = match[4];
    const punctToken = match[5];

    if (envToken !== undefined) {
      nodes.push(
        ...renderTextWithSearchAndEnv(
          envToken,
          '',
          searchQuery,
          envVars,
          `env-${keyCounter++}`
        )
      );
    } else if (strToken !== undefined) {
      if (colonAfterStr !== undefined) {
        nodes.push(
          ...renderTextWithSearchAndEnv(
            strToken,
            'font-medium text-[#247BA0]',
            searchQuery,
            envVars,
            `k-${keyCounter++}`
          )
        );
        nodes.push(
          <span key={`c-${keyCounter++}`} className="text-[#50514F]/60">
            {colonAfterStr}
          </span>
        );
      } else {
        nodes.push(
          ...renderTextWithSearchAndEnv(
            strToken,
            'text-[#265C53]',
            searchQuery,
            envVars,
            `s-${keyCounter++}`
          )
        );
      }
    } else if (keywordToken !== undefined) {
      const cls =
        keywordToken === 'null'
          ? 'font-medium text-[#F25F5C]'
          : 'font-semibold text-[#7C3AED]';
      nodes.push(
        <span key={`t-${keyCounter++}`} className={cls}>
          {keywordToken}
        </span>
      );
    } else if (punctToken !== undefined) {
      nodes.push(
        <span key={`t-${keyCounter++}`} className="text-[#50514F]/60">
          {punctToken}
        </span>
      );
    } else {
      // Number
      nodes.push(
        <span key={`t-${keyCounter++}`} className="text-[#B45309]">
          {full}
        </span>
      );
    }

    lastIdx = match.index + full.length;
  }

  if (lastIdx < line.length) {
    nodes.push(
      ...renderTextWithSearchAndEnv(
        line.slice(lastIdx),
        '',
        searchQuery,
        envVars,
        `e-${keyCounter++}`
      )
    );
  }

  return nodes.length > 0 ? nodes : [' '];
}

interface FoldRange {
  startLine: number;
  endLine: number;
  openChar: '{' | '[';
  closeChar: '}' | ']';
  trailingComma: boolean;
  itemCount: number;
}

function computeJsonFoldRanges(lines: string[]): Map<number, FoldRange> {
  const ranges = new Map<number, FoldRange>();
  const stack: {
    startLine: number;
    openChar: '{' | '[';
    itemCount: number;
    hasContent: boolean;
  }[] = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    let inString = false;
    let escaped = false;

    for (let col = 0; col < line.length; col++) {
      const ch = line[col];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        if (stack.length > 0) stack[stack.length - 1].hasContent = true;
        inString = true;
        continue;
      }

      if (ch === '{' || ch === '[') {
        if (stack.length > 0) stack[stack.length - 1].hasContent = true;
        stack.push({ startLine: lineIdx, openChar: ch, itemCount: 0, hasContent: false });
      } else if (ch === '}' || ch === ']') {
        const node = stack.pop();
        if (node && lineIdx > node.startLine) {
          const count = node.hasContent ? node.itemCount + 1 : 0;
          const trailingComma = line.slice(col + 1).trimStart().startsWith(',');
          ranges.set(node.startLine, {
            startLine: node.startLine,
            endLine: lineIdx,
            openChar: node.openChar,
            closeChar: ch,
            trailingComma,
            itemCount: count,
          });
        }
      } else if (ch === ',') {
        if (stack.length > 0) stack[stack.length - 1].itemCount += 1;
      } else if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
        if (stack.length > 0) stack[stack.length - 1].hasContent = true;
      }
    }
  }

  return ranges;
}

interface JsonCodeViewerProps {
  value: string;
  pretty?: boolean;
  searchQuery?: string;
  emptyText?: string;
  className?: string;
}

export function JsonCodeViewer({
  value,
  pretty = true,
  searchQuery = '',
  emptyText = '(empty)',
  className = '',
}: JsonCodeViewerProps) {
  const { formatted, isJson } = useMemo(() => {
    if (!value) return { formatted: '', isJson: false };
    if (!pretty) {
      const looksJson = /^[\s]*[{[]/.test(value);
      return { formatted: value, isJson: looksJson };
    }
    const res = tryPrettyJson(value);
    return { formatted: res.text, isJson: res.isJson };
  }, [value, pretty]);

  const lines = useMemo(() => (formatted ? formatted.split('\n') : []), [formatted]);

  const foldRanges = useMemo(() => {
    if (!isJson || !pretty || lines.length === 0) return new Map<number, FoldRange>();
    return computeJsonFoldRanges(lines);
  }, [isJson, pretty, lines]);

  const [collapsedLines, setCollapsedLines] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    setCollapsedLines(new Set());
  }, [formatted]);

  useEffect(() => {
    if (searchQuery.trim()) {
      setCollapsedLines(new Set());
    }
  }, [searchQuery]);

  const toggleFold = (lineIdx: number) => {
    setCollapsedLines((prev) => {
      const next = new Set(prev);
      if (next.has(lineIdx)) next.delete(lineIdx);
      else next.add(lineIdx);
      return next;
    });
  };

  const collapseAll = () => {
    const next = new Set<number>();
    for (const [startLine] of foldRanges) {
      // Keep root line 0 expanded if there are nested blocks so keys remain visible
      if (startLine === 0 && foldRanges.size > 1) continue;
      next.add(startLine);
    }
    if (next.size === 0 && foldRanges.has(0)) {
      next.add(0);
    }
    setCollapsedLines(next);
  };

  const expandAll = () => setCollapsedLines(new Set());

  if (!formatted) {
    return (
      <div
        className={`rounded-xl border border-[#E7E5E0] bg-white p-4 font-mono text-xs text-[#50514F]/50 ${className}`}
      >
        {emptyText}
      </div>
    );
  }

  const visibleRows: { lineIdx: number; line: string; range?: FoldRange; collapsed: boolean }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const range = foldRanges.get(i);
    const isCollapsed = Boolean(range && collapsedLines.has(i));
    visibleRows.push({ lineIdx: i, line: lines[i], range, collapsed: isCollapsed });
    if (isCollapsed && range) {
      i = range.endLine;
    }
  }

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-[#E7E5E0] bg-white font-mono text-xs leading-5 ${className}`}
    >
      {foldRanges.size > 0 && (
        <div className="flex items-center justify-between border-b border-[#F1EFEA] bg-[#FAF9F6] px-3 py-1 font-sans text-[11px] text-[#50514F]/70">
          <span>
            {lines.length} lines · {foldRanges.size} foldable {foldRanges.size === 1 ? 'block' : 'blocks'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={expandAll}
              disabled={collapsedLines.size === 0}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#50514F] transition hover:bg-[#EFECE6] disabled:opacity-40"
              title="Expand all JSON blocks"
            >
              <ChevronsUpDown className="h-3 w-3" />
              Expand All
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#50514F] transition hover:bg-[#EFECE6]"
              title="Collapse nested JSON blocks"
            >
              <ChevronsDownUp className="h-3 w-3" />
              Collapse All
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse">
          <tbody>
            {visibleRows.map(({ lineIdx, line, range, collapsed }) => (
              <tr key={lineIdx} className="hover:bg-[#FAF9F6]">
                <td className="w-14 select-none border-r border-[#F1EFEA] bg-[#FAF9F6] px-1.5 py-0.5 text-right text-[11px] tabular-nums text-[#50514F]/40">
                  <div className="flex items-center justify-end gap-0.5">
                    {range ? (
                      <button
                        type="button"
                        onClick={() => toggleFold(lineIdx)}
                        className="flex h-4 w-4 items-center justify-center rounded text-[#50514F]/55 transition hover:bg-[#E7E5E0] hover:text-[#1C1917]"
                        title={collapsed ? 'Expand block' : 'Collapse block'}
                        aria-label={collapsed ? 'Expand block' : 'Collapse block'}
                      >
                        {collapsed ? (
                          <ChevronRight className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    ) : (
                      <span className="inline-block w-4" />
                    )}
                    <span className="min-w-[1.5rem]">{lineIdx + 1}</span>
                  </div>
                </td>
                <td className="whitespace-pre px-3.5 py-0.5 text-[#1C1917]">
                  {collapsed && range ? (
                    <>
                      {highlightJsonLine(
                        line.slice(0, line.lastIndexOf(range.openChar) + 1),
                        searchQuery
                      )}
                      <button
                        type="button"
                        onClick={() => toggleFold(lineIdx)}
                        className="mx-1 inline-flex items-center rounded border border-[#E2DFD7] bg-[#F5F3EE] px-1.5 py-0 text-[10px] font-medium text-[#247BA0] transition hover:border-[#247BA0]/40 hover:bg-[#247BA0]/10"
                        title="Click to expand"
                      >
                        … {range.itemCount}{' '}
                        {range.openChar === '{'
                          ? range.itemCount === 1
                            ? 'key'
                            : 'keys'
                          : range.itemCount === 1
                            ? 'item'
                            : 'items'}
                      </button>
                      <span className="text-[#50514F]/60">
                        {range.closeChar}
                        {range.trailingComma ? ',' : ''}
                      </span>
                    </>
                  ) : isJson ? (
                    highlightJsonLine(line, searchQuery)
                  ) : (
                    line || ' '
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface JsonCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  highlightJson?: boolean;
  envVars?: Record<string, string>;
  placeholder?: string;
  className?: string;
}

export function JsonCodeEditor({
  value,
  onChange,
  highlightJson = true,
  envVars,
  placeholder = '',
  className = '',
}: JsonCodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [hoveredVar, setHoveredVar] = useState<{
    key: string;
    value: string;
    defined: boolean;
    left: number;
    top: number;
    placeBelow: boolean;
  } | null>(null);
  const [suggestionQuery, setSuggestionQuery] = useState<{
    startIdx: number;
    endIdx: number;
    query: string;
    isDoubleBrace: boolean;
    top: number;
  } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const lines = useMemo(() => (value ? value.split('\n') : ['']), [value]);

  const allSuggestions = useMemo(() => {
    if (!envVars) return [];
    const items: { key: string; value: string }[] = Object.entries(envVars).map(([k, v]) => ({
      key: k,
      value: v,
    }));
    for (const [k, desc] of Object.entries(BUILTIN_ENV_DESCRIPTIONS)) {
      if (!(k in envVars)) {
        items.push({ key: k, value: desc });
      }
    }
    return items;
  }, [envVars]);

  const filteredSuggestions = useMemo(() => {
    if (!suggestionQuery) return [];
    const q = suggestionQuery.query.toLowerCase();
    return allSuggestions.filter((item) => item.key.toLowerCase().includes(q));
  }, [allSuggestions, suggestionQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [suggestionQuery?.query]);

  const detectSuggestionAtCursor = (
    nextValue: string,
    cursorPos: number | null,
    scrollTop: number
  ) => {
    if (!envVars || cursorPos === null) {
      setSuggestionQuery(null);
      return;
    }
    const beforeCursor = nextValue.slice(0, cursorPos);
    const match = /\{(\{?)([a-zA-Z0-9_$-]*)$/.exec(beforeCursor);
    if (!match) {
      setSuggestionQuery(null);
      return;
    }
    const lineIdx = beforeCursor.split('\n').length - 1;
    const rawTop = lineIdx * 20 - scrollTop + 34;
    const containerH = containerRef.current?.clientHeight ?? 240;
    const clampedTop = Math.max(28, Math.min(rawTop, Math.max(28, containerH - 40)));
    setSuggestionQuery({
      startIdx: beforeCursor.length - match[0].length,
      endIdx: cursorPos,
      query: match[2],
      isDoubleBrace: match[1] === '{',
      top: clampedTop,
    });
  };

  const applySuggestion = (varKey: string) => {
    if (!suggestionQuery) return;
    const afterStart = value.slice(suggestionQuery.endIdx);
    const closingBraces = afterStart.startsWith('}}')
      ? ''
      : afterStart.startsWith('}')
        ? '}'
        : '}}';
    const inserted = `{{${varKey}${closingBraces}`;
    const nextVal = value.slice(0, suggestionQuery.startIdx) + inserted + afterStart;
    const nextCaret = suggestionQuery.startIdx + `{{${varKey}}}`.length;
    onChange(nextVal);
    setSuggestionQuery(null);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const showSuggestions = Boolean(envVars && suggestionQuery && filteredSuggestions.length > 0);

  const syncScroll = (el: HTMLTextAreaElement) => {
    if (backdropRef.current) {
      backdropRef.current.scrollTop = el.scrollTop;
      backdropRef.current.scrollLeft = el.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = el.scrollTop;
    }
  };

  const handleHoverMove = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    if (!envVars || !backdropRef.current || !containerRef.current) {
      if (hoveredVar) setHoveredVar(null);
      return;
    }
    const spans = backdropRef.current.querySelectorAll<HTMLSpanElement>('[data-env-key]');
    let found: typeof hoveredVar = null;

    for (const span of spans) {
      const r = span.getBoundingClientRect();
      if (
        e.clientX >= r.left &&
        e.clientX <= r.right &&
        e.clientY >= r.top &&
        e.clientY <= r.bottom
      ) {
        const key = span.dataset.envKey ?? '';
        const defined = isEnvVarDefined(key, envVars);
        const val = getEnvVarValue(key, envVars);
        const placeBelow = r.top < 72;
        found = {
          key,
          value: val,
          defined,
          left: Math.max(8, Math.min(r.left, window.innerWidth - 280)),
          top: placeBelow ? r.bottom + 6 : r.top - 6,
          placeBelow,
        };
        break;
      }
    }

    setHoveredVar(found);
  };

  return (
    <div ref={containerRef} className={`relative flex flex-1 ${className}`}>
      <div className="relative flex flex-1 overflow-hidden rounded-lg border border-[#E2DFD7] bg-white focus-within:border-[#247BA0] focus-within:ring-2 focus-within:ring-[#247BA0]/15">
        {/* Line number gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-10 shrink-0 select-none overflow-hidden border-r border-[#EFECE6] bg-[#FAF9F6] py-3 pr-2 text-right font-mono text-[11px] leading-5 tabular-nums text-[#50514F]/40"
        >
          {lines.map((_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>

        {/* Editor area with highlighted backdrop */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <div
            ref={backdropRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre p-3 font-mono text-xs leading-5"
          >
            {lines.map((line, idx) => (
              <div key={idx}>
                {highlightJson
                  ? highlightJsonLine(line, undefined, envVars)
                  : envVars
                    ? renderTextWithSearchAndEnv(line, 'text-[#50514F]', undefined, envVars, `raw-${idx}`)
                    : line || ' '}
              </div>
            ))}
          </div>

          <textarea
            ref={textareaRef}
            value={value}
            spellCheck={false}
            wrap="off"
            placeholder={placeholder}
            onChange={(e) => {
              onChange(e.target.value);
              detectSuggestionAtCursor(
                e.currentTarget.value,
                e.currentTarget.selectionStart,
                e.currentTarget.scrollTop
              );
            }}
            onScroll={(e) => syncScroll(e.currentTarget)}
            onBlur={() => setSuggestionQuery(null)}
            onMouseMove={handleHoverMove}
            onMouseLeave={() => setHoveredVar(null)}
            onKeyDown={(e) => {
              if (showSuggestions && suggestionQuery) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIndex((i) => (i + 1) % filteredSuggestions.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIndex((i) =>
                    i === 0 ? filteredSuggestions.length - 1 : i - 1
                  );
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && suggestionQuery.isDoubleBrace && !e.metaKey && !e.ctrlKey)) {
                  e.preventDefault();
                  const chosen = filteredSuggestions[activeIndex];
                  if (chosen) applySuggestion(chosen.key);
                  return;
                }
                if (e.key === 'Enter') {
                  setSuggestionQuery(null);
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSuggestionQuery(null);
                  return;
                }
              }
              if (e.key === 'Tab') {
                e.preventDefault();
                const el = e.currentTarget;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                const next = value.slice(0, start) + '  ' + value.slice(end);
                onChange(next);
                requestAnimationFrame(() => {
                  if (textareaRef.current) {
                    textareaRef.current.selectionStart = start + 2;
                    textareaRef.current.selectionEnd = start + 2;
                  }
                });
              }
            }}
            className="relative z-10 h-full w-full resize-none whitespace-pre bg-transparent p-3 font-mono text-xs leading-5 text-transparent caret-[#50514F] placeholder:text-[#50514F]/45 focus:outline-none"
          />
        </div>
      </div>

      {hoveredVar && !showSuggestions && (
        <div
          style={{
            left: hoveredVar.left,
            top: hoveredVar.top,
            transform: hoveredVar.placeBelow ? undefined : 'translateY(-100%)',
          }}
          className="pointer-events-none fixed z-[9999] max-w-xs rounded-lg border border-[#E2E1DC] bg-white px-2.5 py-1.5 shadow-[0_8px_24px_rgba(80,81,79,0.16)]"
        >
          <div className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                hoveredVar.defined ? 'bg-[#247BA0]' : 'bg-[#F25F5C]'
              }`}
            />
            <span className="font-mono text-[11px] font-semibold text-[#50514F]">
              {`{{${hoveredVar.key}}}`}
            </span>
          </div>
          <div
            className={`mt-0.5 break-all font-mono text-[11px] ${
              hoveredVar.defined ? 'text-[#247BA0]' : 'text-[#F25F5C]'
            }`}
          >
            {hoveredVar.defined
              ? hoveredVar.value || '(empty string)'
              : 'Not defined in active environment'}
          </div>
        </div>
      )}

      {showSuggestions && suggestionQuery && (
        <div
          style={{ top: suggestionQuery.top }}
          className="absolute left-12 z-50 max-h-48 w-72 overflow-y-auto rounded-xl border border-[#E2E1DC] bg-white p-1 shadow-[0_12px_32px_rgba(80,81,79,0.16)]"
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#50514F]/55">
            Environment Variables
          </div>
          {filteredSuggestions.map((item, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={item.key}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  applySuggestion(item.key);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                  isSelected ? 'bg-[#247BA0]/10 text-[#247BA0]' : 'hover:bg-[#F5F5F4]'
                }`}
              >
                <span className="truncate font-mono text-xs font-semibold text-[#247BA0]">
                  {`{{${item.key}}}`}
                </span>
                <span className="max-w-[130px] truncate font-mono text-[10px] text-[#50514F]/65">
                  {item.value || '(empty)'}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
