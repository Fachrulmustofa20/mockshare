import { Trash2 } from 'lucide-react';
import type { MatchOperator } from '../types';
import { Button } from './ui/Button';
import { Dropdown } from './ui/Dropdown';
import { Input } from './ui/Input';

const OPERATORS: { value: MatchOperator; label: string }[] = [
  { value: 'equals', label: 'equals' },
  { value: 'contains', label: 'contains' },
  { value: 'exists', label: 'exists' },
  { value: 'regex', label: 'regex' },
];

interface ConditionRowProps {
  field: string;
  operator: MatchOperator;
  value: string;
  fieldPlaceholder: string;
  onFieldChange: (val: string) => void;
  onOperatorChange: (op: MatchOperator) => void;
  onValueChange: (val: string) => void;
  onRemove: () => void;
}

export function ConditionRow({
  field,
  operator,
  value,
  fieldPlaceholder,
  onFieldChange,
  onOperatorChange,
  onValueChange,
  onRemove,
}: ConditionRowProps) {
  return (
    <div className="grid grid-cols-12 gap-2">
      <Input
        type="text"
        placeholder={fieldPlaceholder}
        value={field}
        onChange={(e) => onFieldChange(e.target.value)}
        className="col-span-4 font-mono"
      />
      <Dropdown
        value={operator}
        onChange={(val) => onOperatorChange(val as MatchOperator)}
        className="col-span-3 w-full"
        options={OPERATORS}
      />
      <Input
        type="text"
        placeholder={operator === 'exists' ? '(not needed)' : 'Expected value'}
        disabled={operator === 'exists'}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className="col-span-4 font-mono"
      />
      <Button
        variant="ghost"
        size="icon"
        onClick={onRemove}
        className="col-span-1 hover:bg-[#F25F5C]/10 hover:text-[#C43C39]"
        aria-label="Remove condition"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
