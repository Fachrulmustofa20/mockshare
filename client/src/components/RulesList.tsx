import { Clock, Plus } from 'lucide-react';
import type { ResponseRule } from '../types';
import { DefaultFallbackBadge } from './DefaultFallbackToggle';
import { RulePriorityBadge } from './RulePriorityControl';
import { Button } from './ui/Button';

interface RulesListProps {
  rules: ResponseRule[];
  activeRuleId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
}

function summarizeRule(rule: ResponseRule): string[] {
  const tags: string[] = [];
  for (const h of rule.matchHeaders) {
    if (h.key) tags.push(`H: ${h.key}${h.operator === 'exists' ? '' : `=${h.value}`}`);
  }
  for (const q of rule.matchQuery) {
    if (q.key) tags.push(`Q: ${q.key}${q.operator === 'exists' ? '' : `=${q.value}`}`);
  }
  for (const b of rule.matchBody) {
    if (b.path) tags.push(`B: ${b.path}${b.operator === 'exists' ? '' : `=${b.value}`}`);
  }
  return tags;
}

export function RulesList({ rules, activeRuleId, onSelect, onAdd }: RulesListProps) {
  return (
    <div
      data-tour="rules-list"
      className="flex h-full flex-col overflow-hidden border-b border-[#E0E1DF] bg-[#F5F5F4]/60 lg:border-b-0"
    >
      <div className="flex items-center justify-between border-b border-[#E0E1DF] px-4 py-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#50514F]/75">
          Response Rules ({rules.length})
        </h3>
        <Button variant="softBlue" size="xs" onClick={onAdd}>
          <Plus className="h-3 w-3" /> Add Rule
        </Button>
      </div>

      <div className="flex-1 divide-y divide-[#E0E1DF] overflow-y-auto">
        {rules.map((r) => {
          const selected = r.id === activeRuleId;
          const tags = summarizeRule(r);
          const statusStyle =
            r.statusCode >= 500
              ? 'border-[#F25F5C]/40 bg-[#F25F5C]/12 text-[#B8322F]'
              : r.statusCode >= 400
                ? 'border-[#FFE066] bg-[#FFE066]/40 text-[#6E590B]'
                : 'border-[#70C1B3]/50 bg-[#70C1B3]/20 text-[#265C53]';

          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onSelect(r.id)}
              className={`relative w-full px-4 py-3 text-left transition ${
                selected ? 'bg-white' : 'hover:bg-[#EBECEB]/70'
              }`}
            >
              {selected && (
                <span
                  className="absolute inset-y-0 left-0 w-[3px] bg-[#247BA0]"
                  aria-hidden="true"
                />
              )}
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`truncate text-xs font-medium ${
                    selected ? 'text-[#247BA0]' : 'text-[#50514F]'
                  }`}
                >
                  {r.name}
                </span>
                <span
                  className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${statusStyle}`}
                >
                  {r.statusCode}
                </span>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] text-[#50514F]/70">
                {r.isDefault ? (
                  <DefaultFallbackBadge />
                ) : (
                  <>
                    <RulePriorityBadge priority={r.priority} />
                    {tags.length === 0 ? (
                      <span className="text-[#50514F]/55">No conditions (always matches)</span>
                    ) : (
                      tags.slice(0, 2).map((tag, i) => (
                        <span
                          key={i}
                          className="max-w-[140px] truncate rounded border border-[#E0E1DF] bg-white px-1.5 py-0.5 font-mono text-[#247BA0]"
                        >
                          {tag}
                        </span>
                      ))
                    )}
                    {tags.length > 2 && (
                      <span className="text-[#50514F]/60">+{tags.length - 2} more</span>
                    )}
                  </>
                )}
                {r.delayEnabled && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-[#FFE066]/45 px-1.5 py-0.5 font-mono tabular-nums text-[#6E590B]">
                    <Clock className="h-2.5 w-2.5" /> {r.delayMs}ms
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
