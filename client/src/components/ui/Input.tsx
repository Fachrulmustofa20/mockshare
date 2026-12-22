import type {
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

const BASE_FIELD =
  'rounded-lg border border-[#E2E1DC] bg-[#FAF9F6] text-[#50514F] placeholder:text-[#50514F]/45 transition focus:border-[#247BA0] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#247BA0]/15 disabled:opacity-45';

export function Input({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${BASE_FIELD} px-3 py-1.5 text-xs ${className}`} {...props} />;
}

export function Select({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`${BASE_FIELD} px-2.5 py-1.5 text-xs ${className}`} {...props}>
      {children}
    </select>
  );
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${BASE_FIELD} px-3 py-2 text-sm ${className}`} {...props} />;
}
