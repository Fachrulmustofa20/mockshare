import { Plus, Trash2 } from 'lucide-react';
import { Button } from './Button';
import { Input } from './Input';

export interface KeyValueRow {
  key: string;
  value: string;
}

interface KeyValueListProps {
  rows: KeyValueRow[];
  onChange: (rows: KeyValueRow[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
}

export function KeyValueList({
  rows,
  onChange,
  keyPlaceholder = 'Key',
  valuePlaceholder = 'Value',
  addLabel = 'Add Row',
}: KeyValueListProps) {
  return (
    <div className="space-y-2">
      {rows.map((row, idx) => (
        <div key={idx} className="grid grid-cols-12 gap-2">
          <Input
            type="text"
            placeholder={keyPlaceholder}
            value={row.key}
            onChange={(e) => {
              const next = [...rows];
              next[idx] = { ...row, key: e.target.value };
              onChange(next);
            }}
            className="col-span-5 font-mono"
          />
          <Input
            type="text"
            placeholder={valuePlaceholder}
            value={row.value}
            onChange={(e) => {
              const next = [...rows];
              next[idx] = { ...row, value: e.target.value };
              onChange(next);
            }}
            className="col-span-6 font-mono"
          />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onChange(rows.filter((_, i) => i !== idx))}
            className="col-span-1 hover:bg-[#F25F5C]/10 hover:text-[#C43C39]"
            aria-label="Remove row"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        variant="dashed"
        size="sm"
        onClick={() => onChange([...rows, { key: '', value: '' }])}
      >
        <Plus className="h-3.5 w-3.5" /> {addLabel}
      </Button>
    </div>
  );
}
