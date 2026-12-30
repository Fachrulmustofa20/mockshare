import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes } from 'react';

export const BUILTIN_ENV_DESCRIPTIONS: Record<string, string> = {
  $timestamp: 'Current Unix timestamp (seconds)',
  $isoTimestamp: 'Current ISO-8601 timestamp',
  $randomInt: 'Random integer (0-999)',
  $guid: 'Random UUID v4',
};

export function isEnvVarDefined(rawKey: string, envVars: Record<string, string>): boolean {
  const key = rawKey.trim();
  return key in envVars || key in BUILTIN_ENV_DESCRIPTIONS;
}

export function getEnvVarValue(rawKey: string, envVars: Record<string, string>): string {
  const key = rawKey.trim();
  if (key in envVars) return envVars[key];
  return BUILTIN_ENV_DESCRIPTIONS[key] ?? '';
}

interface EnvInputProps extends InputHTMLAttributes<HTMLInputElement> {
  value: string;
  envVars: Record<string, string>;
  wrapperClassName?: string;
}

interface HoveredVarInfo {
  key: string;
  value: string;
  defined: boolean;
  left: number;
  top: number;
  placeBelow: boolean;
}

/**
 * Monospace input that:
 * - Highlights `{{envVar}}` tokens (blue when defined, red when missing)
 * - Suggests environment variables when typing `{`
 * - Shows a hover tooltip with the variable value when hovering over `{{envVar}}`
 */
export function EnvInput({
  value,
  envVars,
  className = '',
  wrapperClassName = '',
  onScroll,
  onChange,
  onKeyDown,
  onBlur,
  onMouseMove,
  onMouseLeave,
  ...props
}: EnvInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const [suggestionQuery, setSuggestionQuery] = useState<{
    startIdx: number;
    endIdx: number;
    query: string;
  } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hoveredVar, setHoveredVar] = useState<HoveredVarInfo | null>(null);

  const syncScroll = (target: HTMLInputElement) => {
    if (backdropRef.current) {
      backdropRef.current.scrollLeft = target.scrollLeft;
    }
  };

  const allSuggestions = useMemo(() => {
    const items: { key: string; value: string; isBuiltin: boolean }[] = Object.entries(envVars).map(
      ([k, v]) => ({ key: k, value: v, isBuiltin: false })
    );
    for (const [k, desc] of Object.entries(BUILTIN_ENV_DESCRIPTIONS)) {
      if (!(k in envVars)) {
        items.push({ key: k, value: desc, isBuiltin: true });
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

  const detectSuggestionAtCursor = (nextValue: string, cursorPos: number | null) => {
    if (cursorPos === null) {
      setSuggestionQuery(null);
      return;
    }
    const beforeCursor = nextValue.slice(0, cursorPos);
    const match = /\{(\{?)([a-zA-Z0-9_$-]*)$/.exec(beforeCursor);
    if (!match) {
      setSuggestionQuery(null);
      return;
    }
    const startIdx = beforeCursor.length - match[0].length;
    setSuggestionQuery({
      startIdx,
      endIdx: cursorPos,
      query: match[2],
    });
  };

  const applySuggestion = (varKey: string) => {
    if (!suggestionQuery || !inputRef.current) return;
    const afterStart = value.slice(suggestionQuery.endIdx);
    const closingBraces = afterStart.startsWith('}}')
      ? ''
      : afterStart.startsWith('}')
        ? '}'
        : '}}';
    const inserted = `{{${varKey}${closingBraces}`;
    const nextVal =
      value.slice(0, suggestionQuery.startIdx) + inserted + afterStart;

    // Trigger React synthetic-like change via native setter + input event, or direct onChange
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;
    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(inputRef.current, nextVal);
      inputRef.current.dispatchEvent(new Event('input', { bubbles: true }));
    }

    const nextCaret = suggestionQuery.startIdx + `{{${varKey}}}`.length;
    setSuggestionQuery(null);
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleHoverMove = (e: React.MouseEvent<HTMLInputElement>) => {
    if (!backdropRef.current || !inputRef.current) {
      setHoveredVar(null);
      return;
    }
    const spans = backdropRef.current.querySelectorAll<HTMLSpanElement>('[data-env-key]');
    const inputRect = inputRef.current.getBoundingClientRect();
    let found: HoveredVarInfo | null = null;

    for (const span of spans) {
      const r = span.getBoundingClientRect();
      if (
        e.clientX >= r.left &&
        e.clientX <= r.right &&
        e.clientY >= inputRect.top &&
        e.clientY <= inputRect.bottom
      ) {
        const key = span.dataset.envKey ?? '';
        const defined = isEnvVarDefined(key, envVars);
        const val =
          key in envVars
            ? envVars[key]
            : BUILTIN_ENV_DESCRIPTIONS[key] ?? '';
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

  const parts = value.split(/(\{\{[^}]+\}\})/g);
  const showSuggestions = suggestionQuery !== null && filteredSuggestions.length > 0;

  return (
    <div className={`relative ${wrapperClassName}`}>
      <div className="relative overflow-hidden rounded-lg border border-[#E2E1DC] bg-[#FAF9F6] transition focus-within:border-[#247BA0] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#247BA0]/15">
        {/* Colored text backdrop */}
        <div
          ref={backdropRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre px-3 py-1.5 font-mono text-xs ${className}`}
        >
          {value ? (
            <span>
              {parts.map((part, idx) => {
                const match = /^\{\{([^}]+)\}\}$/.exec(part);
                if (!match) {
                  return (
                    <span key={idx} className="text-[#50514F]">
                      {part}
                    </span>
                  );
                }
                const key = match[1].trim();
                const defined = isEnvVarDefined(key, envVars);
                return (
                  <span
                    key={idx}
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
              })}
            </span>
          ) : null}
        </div>

        {/* Transparent interactive input */}
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            onChange?.(e);
            detectSuggestionAtCursor(e.currentTarget.value, e.currentTarget.selectionStart);
          }}
          onKeyDown={(e) => {
            if (showSuggestions) {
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
              if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                e.preventDefault();
                const chosen = filteredSuggestions[activeIndex];
                if (chosen) applySuggestion(chosen.key);
                return;
              }
              if (e.key === 'Tab') {
                e.preventDefault();
                const chosen = filteredSuggestions[activeIndex];
                if (chosen) applySuggestion(chosen.key);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setSuggestionQuery(null);
                return;
              }
            }
            onKeyDown?.(e);
          }}
          onBlur={(e) => {
            setSuggestionQuery(null);
            onBlur?.(e);
          }}
          onScroll={(e) => {
            syncScroll(e.currentTarget);
            onScroll?.(e);
          }}
          onMouseMove={(e) => {
            handleHoverMove(e);
            onMouseMove?.(e);
          }}
          onMouseLeave={(e) => {
            setHoveredVar(null);
            onMouseLeave?.(e);
          }}
          className={`relative z-10 w-full bg-transparent px-3 py-1.5 font-mono text-xs text-transparent caret-[#50514F] placeholder:text-[#50514F]/45 focus:outline-none ${className}`}
          {...props}
        />
      </div>

      {/* Hover Tooltip showing resolved env value */}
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

      {/* Autocomplete Suggestions Dropdown */}
      {showSuggestions && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-48 w-72 overflow-y-auto rounded-xl border border-[#E2E1DC] bg-white p-1 shadow-[0_12px_32px_rgba(80,81,79,0.16)]">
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
