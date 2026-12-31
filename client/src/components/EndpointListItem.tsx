import { Check, Copy, Edit3, GripVertical, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Endpoint } from '../types';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';

interface EndpointListItemProps {
  endpoint: Endpoint;
  selected: boolean;
  shareableUrl: string;
  dropIndicator?: 'before' | 'after' | null;
  isDragging?: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
}

export function EndpointListItem({
  endpoint,
  selected,
  shareableUrl,
  dropIndicator = null,
  isDragging = false,
  onSelect,
  onEdit,
  onDelete,
  onPointerDown,
}: EndpointListItemProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await navigator.clipboard.writeText(shareableUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      data-drop-item={endpoint.id}
      onPointerDown={onPointerDown}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group relative cursor-pointer select-none border-b border-[#E0E1DF] px-4 py-3 transition active:cursor-grabbing focus:outline-none focus-visible:bg-white ${
        selected ? 'bg-white' : 'hover:bg-[#EBECEB]/70'
      } ${!endpoint.enabled ? 'opacity-55' : ''} ${isDragging ? 'cursor-grabbing opacity-40' : ''}`}
    >
      {selected && (
        <span
          className="absolute inset-y-0 left-0 w-[3px] rounded-r bg-[#247BA0]"
          aria-hidden="true"
        />
      )}
      {dropIndicator === 'before' && (
        <span
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[#247BA0]"
          aria-hidden="true"
        />
      )}
      {dropIndicator === 'after' && (
        <span
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[#247BA0]"
          aria-hidden="true"
        />
      )}

      {/* Top Row: Drag Handle + Endpoint Name + Status + Quick Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <GripVertical
            className="h-3.5 w-3.5 shrink-0 cursor-grab text-[#50514F]/30 opacity-0 transition group-hover:opacity-100 active:cursor-grabbing"
            aria-hidden="true"
          />
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              endpoint.enabled ? 'bg-[#70C1B3]' : 'bg-[#50514F]/30'
            }`}
            title={endpoint.enabled ? 'Enabled' : 'Disabled'}
          />
          <span
            className={`truncate text-xs font-semibold ${
              selected ? 'text-[#247BA0]' : 'text-[#50514F]'
            }`}
          >
            {endpoint.name || endpoint.path}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {endpoint.passthrough && (
            <span
              title="Pass-through proxy enabled"
              className="rounded bg-[#247BA0]/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#247BA0] group-hover:hidden group-focus-within:hidden"
            >
              Proxy
            </span>
          )}
          {typeof endpoint.rulesCount === 'number' && (
            <span className="rounded bg-[#EBECEB] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#50514F]/75 group-hover:hidden group-focus-within:hidden">
              {endpoint.rulesCount} {endpoint.rulesCount === 1 ? 'rule' : 'rules'}
            </span>
          )}

          <div className="hidden items-center gap-0.5 group-hover:flex group-focus-within:flex">
            <Button
              variant="ghost"
              size="icon"
              onClick={handleCopy}
              title="Copy endpoint URL"
              aria-label="Copy endpoint URL"
              className="p-1"
            >
              {copied ? (
                <Check className="h-3 w-3 text-[#70C1B3]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              title="Edit endpoint"
              aria-label="Edit endpoint"
              className="p-1"
            >
              <Edit3 className="h-3 w-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              title="Delete endpoint"
              aria-label="Delete endpoint"
              className="p-1 hover:bg-[#F25F5C]/10 hover:text-[#C43C39]"
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        </div>
      </div>

      {/* Bottom Row: Method Badge + Endpoint Path */}
      <div className="mt-1.5 flex items-center gap-2 pl-3.5">
        <MethodBadge method={endpoint.method} />
        <span className="truncate font-mono text-[11px] text-[#50514F]/75">
          {endpoint.path}
        </span>
      </div>
    </div>
  );
}
