import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  return (
    <ModalDialog open={open} title={title} onClose={onClose} maxWidthClass="max-w-md">
      <div className="space-y-5 p-6">
        <p className="whitespace-normal [overflow-wrap:anywhere] text-xs leading-relaxed text-[#50514F]/85">
          {message}
        </p>

        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="md" autoFocus onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant="primary"
            size="md"
            className="bg-[#F25F5C] hover:bg-[#D94B48]"
            onClick={async () => {
              await onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
