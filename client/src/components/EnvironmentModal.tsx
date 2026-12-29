import { Check, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Environment, KeyValueItem } from '../types';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input } from './ui/Input';

interface EnvironmentModalProps {
  open: boolean;
  environments: Environment[];
  onClose: () => void;
  onCreate: (data: { name: string; variables: KeyValueItem[]; isActive: boolean }) => Promise<void>;
  onUpdate: (id: string, data: Partial<Environment>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function EnvironmentModal({
  open,
  environments,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: EnvironmentModalProps) {
  const [selectedId, setSelectedId] = useState<string>('');
  const [name, setName] = useState('');
  const [variables, setVariables] = useState<KeyValueItem[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const active = environments.find((e) => e.isActive) ?? environments[0];
    if (active) {
      setSelectedId(active.id);
      setName(active.name);
      setVariables(active.variables.length > 0 ? active.variables : [{ key: '', value: '', enabled: true }]);
    } else {
      setSelectedId('');
      setName('Local / QA');
      setVariables([{ key: 'baseUrl', value: 'https://api.example.com', enabled: true }]);
    }
  }, [open, environments]);

  const selectEnv = (env: Environment) => {
    setSelectedId(env.id);
    setName(env.name);
    setVariables(env.variables.length > 0 ? env.variables : [{ key: '', value: '', enabled: true }]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = variables.filter((v) => v.key.trim().length > 0);
    setSaving(true);
    try {
      if (selectedId) {
        await onUpdate(selectedId, { name: name.trim() || 'Environment', variables: cleaned });
      } else {
        await onCreate({
          name: name.trim() || 'Default Environment',
          variables: cleaned,
          isActive: true,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Manage Environments"
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSave} className="space-y-4 p-6">
        <div className="flex flex-wrap items-center gap-2">
          {environments.map((env) => (
            <button
              key={env.id}
              type="button"
              onClick={() => selectEnv(env)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                selectedId === env.id
                  ? 'border-[#247BA0] bg-[#247BA0]/10 text-[#247BA0]'
                  : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#50514F] hover:bg-[#F3F1EC]'
              }`}
            >
              {env.isActive && <Check className="h-3 w-3 text-[#70C1B3]" />}
              {env.name}
            </button>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => {
              setSelectedId('');
              setName(`Environment ${environments.length + 1}`);
              setVariables([{ key: '', value: '', enabled: true }]);
            }}
          >
            <Plus className="h-3 w-3" /> New Env
          </Button>
        </div>

        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
              Environment Name
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Staging / QA"
              className="w-full py-2 text-sm"
            />
          </div>
          {selectedId && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onUpdate(selectedId, { isActive: true })}
              >
                Set Active
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={async () => {
                  await onDelete(selectedId);
                  setSelectedId('');
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#50514F]">
              Variables (use as <code className="rounded bg-[#F3F1EC] px-1">{'{{key}}'}</code>)
            </span>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() =>
                setVariables((prev) => [...prev, { key: '', value: '', enabled: true }])
              }
            >
              <Plus className="h-3 w-3" /> Add Variable
            </Button>
          </div>

          <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
            {variables.map((v, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={v.enabled}
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, enabled: e.target.checked } : item
                      )
                    )
                  }
                  className="h-3.5 w-3.5 rounded accent-[#247BA0]"
                />
                <Input
                  value={v.key}
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item))
                    )
                  }
                  placeholder="KEY"
                  className="flex-1 font-mono text-xs"
                />
                <Input
                  value={v.value}
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
                    )
                  }
                  placeholder="Value"
                  className="flex-[1.4] font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setVariables((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[#F25F5C]" />
                </Button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Environment'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
