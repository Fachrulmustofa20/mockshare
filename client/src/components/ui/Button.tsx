import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'ghost'
  | 'danger'
  | 'softBlue'
  | 'dashed';

export type ButtonSize = 'xs' | 'sm' | 'md' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-[#50514F] text-white hover:bg-[#3E3F3D] border border-transparent',
  secondary:
    'bg-white text-[#50514F] border border-[#E2E1DC] hover:bg-[#F3F2EE] hover:text-[#3A3B39]',
  success: 'bg-[#70C1B3] text-[#1A3833] hover:bg-[#5FB4A5] border border-transparent',
  ghost:
    'bg-transparent text-[#50514F]/75 border border-transparent hover:bg-[#EFECE6] hover:text-[#50514F]',
  danger:
    'bg-white text-[#50514F]/80 border border-[#E7E5E0] hover:border-[#F25F5C]/40 hover:bg-[#F25F5C]/10 hover:text-[#C43C39]',
  softBlue:
    'bg-white text-[#247BA0] border border-[#E2E1DC] hover:border-[#247BA0]/40 hover:bg-[#247BA0]/10',
  dashed:
    'bg-transparent text-[#50514F]/80 border border-dashed border-[#D6D4CE] hover:border-[#247BA0] hover:text-[#247BA0]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'px-2 py-1 text-[11px] rounded-md gap-1',
  sm: 'px-2.5 py-1.5 text-xs rounded-lg gap-1.5',
  md: 'px-4 py-2 text-xs rounded-lg gap-1.5',
  icon: 'p-1.5 text-xs rounded-lg',
};

export function Button({
  variant = 'secondary',
  size = 'sm',
  type = 'button',
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-medium transition disabled:pointer-events-none disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
