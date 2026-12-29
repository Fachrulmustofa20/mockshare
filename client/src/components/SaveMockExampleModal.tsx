import { useEffect, useState } from 'react';
import type { HttpMethod } from '../types';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input } from './ui/Input';

interface SaveMockExampleModalProps {
  open: boolean;
  initialMethod: HttpMethod;
  initialPath: string;
  initialStatus: number;
  onClose: () => void;
  onSave: (params: {
    method: HttpMethod;
    path: string;
    endpointName: string;
    ruleName: string;
    isDefault: boolean;
  }) => Promise<void>;
}

export function SaveMockExampleModal({
  open,
  initialMethod,
  initialPath,
  initialStatus,
  onClose,
  onSave,
}: SaveMockExampleModalProps) {
  const [path, setPath] = useState('/');
  const [endpointName, setEndpointName] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [isDefault, setIsDefault] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPath(initialPath || '/');
    setEndpointName(`${initialMethod} ${initialPath || '/'}`);
    setRuleName(`Captured ${initialStatus} Response`);
    setIsDefault(initialStatus >= 200 && initialStatus < 300);
  }, [open, initialMethod, initialPath, initialStatus]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        method: initialMethod,
        path: path.trim() || '/',
        endpointName: endpointName.trim() || `${initialMethod} ${path.trim() || '/'}`,
        ruleName: ruleName.trim() || `Captured ${initialStatus} Response`,
        isDefault,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Save Response as Mock Example"
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        <p className="text-xs leading-relaxed text-[#50514F]/70">
          Creates or updates the matching local mock endpoint and saves this live response as a reusable rule.
        </p>

        <div className="flex items-center gap-2 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2">
          <MethodBadge method={initialMethod} />
          <span className="font-mono text-xs font-semibold text-[#265C53]">
            Status {initialStatus}
          </span>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Mock Endpoint Path
          </label>
          <Input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="/v1/orders"
            className="w-full font-mono text-xs"
            required
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Endpoint Name (used if creating new endpoint)
          </label>
          <Input
            value={endpointName}
            onChange={(e) => setEndpointName(e.target.value)}
            placeholder="Get Orders"
            className="w-full text-sm"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Response Rule Name
          </label>
          <Input
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="Success 200 Response"
            className="w-full text-sm"
            required
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-[#50514F]">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-[#247BA0]"
          />
          Set as Default Fallback response for this endpoint
        </label>

        <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save to Local Mock'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
