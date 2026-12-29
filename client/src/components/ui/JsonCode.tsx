import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

const JSON_TOKEN_REGEX =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|([{}\[\],:])/g;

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

function highlightJsonLine(line: string, searchQuery?: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  JSON_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  const pushPlain = (text: string) => {
    if (!text) return;
    if (searchQuery && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const lower = text.toLowerCase();
      let start = 0;
      let idx = lower.indexOf(q, start);
      if (idx >= 0) {
        while (idx >= 0) {
          if (idx > start) nodes.push(text.slice(start, idx));
          nodes.push(
            <mark
              key={`m-${keyCounter++}`}
              className="rounded-xs bg-[#FFE066] text-[#1C1917]"
            >
              {text.slice(idx, idx + q.length)}
            </mark>
          );
          start = idx + q.length;
          idx = lower.indexOf(q, start);
        }
        if (start < text.length) nodes.push(text.slice(start));
        return;
      }
    }
    nodes.push(text);
  };

  while ((match = JSON_TOKEN_REGEX.exec(line)) !== null) {
    if (match.index > lastIdx) {
      pushPlain(line.slice(lastIdx, match.index));
    }

    const full = match[0];
    const strToken = match[1];
    const colonAfterStr = match[2];
    const keywordToken = match[3];
    const punctToken = match[4];

    if (strToken !== undefined) {
      if (colonAfterStr !== undefined) {
        nodes.push(
          <span key={`t-${keyCounter++}`} className="font-medium text-[#247BA0]">
            {strToken}
          </span>
        );
        nodes.push(
          <span key={`c-${keyCounter++}`} className="text-[#50514F]/60">
            {colonAfterStr}
          </span>
        );
      } else {
        nodes.push(
          <span key={`t-${keyCounter++}`} className="text-[#265C53]">
            {strToken}
          </span>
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
    pushPlain(line.slice(lastIdx));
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
  placeholder?: string;
  className?: string;
}

export function JsonCodeEditor({
  value,
  onChange,
  highlightJson = true,
  placeholder = '',
  className = '',
}: JsonCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const lines = useMemo(() => (value ? value.split('\n') : ['']), [value]);

  const syncScroll = (el: HTMLTextAreaElement) => {
    if (backdropRef.current) {
      backdropRef.current.scrollTop = el.scrollTop;
      backdropRef.current.scrollLeft = el.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = el.scrollTop;
    }
  };

  return (
    <div
      className={`relative flex flex-1 overflow-hidden rounded-lg border border-[#E2DFD7] bg-white focus-within:border-[#247BA0] focus-within:ring-2 focus-within:ring-[#247BA0]/15 ${className}`}
    >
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
              {highlightJson ? highlightJsonLine(line) : line || ' '}
            </div>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          value={value}
          spellCheck={false}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => syncScroll(e.currentTarget)}
          onKeyDown={(e) => {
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
          className="relative z-10 h-full w-full resize-none bg-transparent p-3 font-mono text-xs leading-5 text-transparent caret-[#50514F] placeholder:text-[#50514F]/45 focus:outline-none"
        />
      </div>
    </div>
  );
}
