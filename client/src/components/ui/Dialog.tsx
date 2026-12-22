import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';

interface ModalDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: ReactNode;
}

export function ModalDialog({
  open,
  title,
  onClose,
  maxWidthClass = 'max-w-md',
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-auto w-[calc(100%-2rem)] ${maxWidthClass} overflow-x-hidden rounded-2xl border border-[#E7E5E0] bg-white p-0 text-[#50514F] shadow-[0_20px_50px_rgba(80,81,79,0.14)]`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#EFECE6] px-6 py-4">
        <h1
          id={titleId}
          className="min-w-0 flex-1 [overflow-wrap:anywhere] text-[15px] font-semibold tracking-tight text-[#50514F]"
        >
          {title}
        </h1>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog">
          <X className="h-4 w-4" />
        </Button>
      </div>
      {children}
    </dialog>
  );
}
