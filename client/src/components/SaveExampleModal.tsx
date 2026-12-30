import { useEffect, useState } from 'react';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input } from './ui/Input';

interface SaveExampleModalProps {
  open: boolean;
  method: string;
  url: string;
  statusCode: number;
  statusText: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}

export function SaveExampleModal({
  open,
  method,
  url,
  statusCode,
  statusText,
  onClose,
  onSave,
}: SaveExampleModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(`${statusCode} ${statusText || 'Response'}`.trim());
  }, [open, statusCode, statusText]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onSave(trimmed);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Save Response as Example"
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        <p className="text-xs leading-relaxed text-[#50514F]/70">
          Save this request and response snapshot as an Example under this HTTP request. You can inspect it later or convert it into a local MockShare endpoint anytime.
        </p>

        <div className="flex items-center gap-2 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2">
          <MethodBadge method={method} />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#50514F]/80">
            {url}
          </span>
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
              statusCode < 400
                ? 'bg-[#70C1B3]/20 text-[#265C53]'
                : 'bg-[#F25F5C]/15 text-[#B8322F]'
            }`}
          >
            {statusCode}
          </span>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Example Name
          </label>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. 200 OK - Success Response"
            className="w-full text-sm"
            required
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={saving || !name.trim()}>
            {saving ? 'Saving...' : 'Save Example'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
