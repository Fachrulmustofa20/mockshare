import type { ReactNode } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  fullWidth = false,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      className={`${
        fullWidth ? 'flex w-full' : 'inline-flex'
      } items-center gap-0.5 rounded-lg border border-[#E7E5E0] bg-[#EFECE6] p-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`${
              fullWidth ? 'flex-1 justify-center' : ''
            } inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              active
                ? 'bg-white text-[#50514F] shadow-xs'
                : 'text-[#50514F]/65 hover:text-[#50514F]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
