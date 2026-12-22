import { ShieldCheck } from 'lucide-react';

interface DefaultFallbackToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function DefaultFallbackToggle({ checked, onChange }: DefaultFallbackToggleProps) {
  return (
    <label
      className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
        checked
          ? 'border-[#247BA0]/40 bg-[#247BA0]/10 text-[#247BA0]'
          : 'border-[#E0E1DF] bg-[#FAF9F6] text-[#50514F]/80 hover:bg-[#F3F1EC]'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 rounded border-[#E0E1DF] accent-[#247BA0]"
      />
      <ShieldCheck className={`h-3.5 w-3.5 ${checked ? 'text-[#247BA0]' : 'text-[#50514F]/55'}`} />
      <span>Default fallback</span>
    </label>
  );
}

export function DefaultFallbackBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-[#247BA0]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#247BA0]">
      <ShieldCheck className="h-2.5 w-2.5" />
      Default Fallback
    </span>
  );
}
