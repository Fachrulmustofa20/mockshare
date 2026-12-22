import { ListOrdered, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Dropdown } from './ui/Dropdown';
import { Input } from './ui/Input';

interface RulePriorityControlProps {
  priority: number;
  onChange: (priority: number) => void;
}

const PRESET_PRIORITIES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const CUSTOM_VALUE = '__custom__';

export function RulePriorityControl({ priority, onChange }: RulePriorityControlProps) {
  const safeValue = Math.max(1, priority || 1);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customInput, setCustomInput] = useState(String(safeValue));

  const values = PRESET_PRIORITIES.includes(safeValue)
    ? PRESET_PRIORITIES
    : [...PRESET_PRIORITIES, safeValue].sort((a, b) => a - b);

  const handleSelect = (val: string) => {
    if (val === CUSTOM_VALUE) {
      setCustomInput(String(safeValue));
      setCustomModalOpen(true);
      return;
    }
    onChange(Number(val));
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.max(1, Math.round(Number(customInput) || 1));
    onChange(parsed);
    setCustomModalOpen(false);
  };

  return (
    <>
      <Dropdown
        ariaLabel="Rule priority"
        value={String(safeValue)}
        onChange={handleSelect}
        triggerClassName="bg-[#FAF9F6] border-[#E0E1DF] py-1 px-2.5 font-medium hover:bg-[#F3F1EC]"
        options={[
          ...values.map((num) => ({
            value: String(num),
            label: (
              <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums">
                <ListOrdered className="h-3.5 w-3.5 text-[#247BA0]" />
                <span>Priority #{num}</span>
                {num === 1 && (
                  <span className="font-sans text-[10px] text-[#50514F]/60">(Highest)</span>
                )}
              </span>
            ),
          })),
          {
            value: CUSTOM_VALUE,
            label: (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#247BA0]">
                <Pencil className="h-3 w-3" />
                <span>Custom priority...</span>
              </span>
            ),
          },
        ]}
      />

      <ModalDialog
        open={customModalOpen}
        title="Custom Priority"
        onClose={() => setCustomModalOpen(false)}
        maxWidthClass="max-w-xs"
      >
        <form onSubmit={handleCustomSubmit} className="space-y-4 p-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
              Priority Number (1 = Highest)
            </label>
            <Input
              type="number"
              min={1}
              autoFocus
              required
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              className="w-full py-2 font-mono text-sm tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setCustomModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Apply
            </Button>
          </div>
        </form>
      </ModalDialog>
    </>
  );
}

export function RulePriorityBadge({ priority }: { priority: number }) {
  return (
    <span className="rounded bg-[#EBECEB] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#50514F]">
      #{priority}
    </span>
  );
}
