import { Loader2 } from 'lucide-react';

interface LoadingOverlayProps {
  visible: boolean;
  label?: string;
}

export function LoadingOverlay({ visible, label = 'Saving...' }: LoadingOverlayProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#50514F]/20 backdrop-blur-[1.5px]"
    >
      <div className="flex items-center gap-2.5 rounded-xl border border-[#E0E1DF] bg-white px-4 py-3 text-xs font-medium text-[#50514F] shadow-[0_12px_32px_rgba(80,81,79,0.16)]">
        <Loader2 className="h-4 w-4 animate-spin text-[#247BA0]" />
        <span>{label}</span>
      </div>
    </div>
  );
}
