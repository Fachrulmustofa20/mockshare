import { Sparkles } from 'lucide-react';
import { Button } from './Button';

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  error?: string;
  onFormatJson?: () => void;
}

export function CodeEditor({
  value,
  onChange,
  rows = 6,
  placeholder,
  error,
  onFormatJson,
}: CodeEditorProps) {
  return (
    <div className="space-y-1.5">
      {onFormatJson && (
        <div className="flex justify-end">
          <Button variant="ghost" size="xs" onClick={onFormatJson}>
            <Sparkles className="h-3 w-3 text-[#247BA0]" />
            Format JSON
          </Button>
        </div>
      )}
      <textarea
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        placeholder={placeholder}
        className="w-full rounded-xl border border-[#E5E2DA] bg-[#F7F5F0] p-3 font-mono text-xs leading-relaxed text-[#50514F] placeholder:text-[#50514F]/45 focus:border-[#247BA0] focus:bg-[#FCFBF8] focus:outline-none"
      />
      {error && <p className="text-[11px] text-[#C43C39]">{error}</p>}
    </div>
  );
}
