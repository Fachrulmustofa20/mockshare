import { useEffect, useId, useState } from 'react';
import type { Project } from '../types';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input, Textarea } from './ui/Input';

interface ProjectModalProps {
  open: boolean;
  initial?: Project | null;
  onClose: () => void;
  onSave: (data: {
    name: string;
    slug: string;
    description: string;
    passthroughUrl: string;
  }) => Promise<void>;
}

export function ProjectModal({ open, initial, onClose, onSave }: ProjectModalProps) {
  const nameId = useId();
  const slugId = useId();
  const descId = useId();
  const targetUrlId = useId();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [passthroughUrl, setPassthroughUrl] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setSlug(initial?.slug ?? '');
    setDescription(initial?.description ?? '');
    setPassthroughUrl(initial?.passthroughUrl ?? '');
    setSlugTouched(Boolean(initial));
    setError('');
  }, [open, initial]);

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slugTouched) {
      setSlug(
        val
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '')
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim(),
        passthroughUrl: passthroughUrl.trim().replace(/\/+$/, ''),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save project');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      title={initial ? 'Edit Project' : 'New Mock Project'}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        {error && (
          <div className="rounded-lg border border-[#F25F5C]/35 bg-[#F25F5C]/10 px-3 py-2 text-xs text-[#B8322F]">
            {error}
          </div>
        )}

        <div>
          <label htmlFor={nameId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Project Name
          </label>
          <Input
            id={nameId}
            type="text"
            required
            autoFocus
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="e.g. Payment Gateway Mock"
            className="w-full py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor={slugId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Shareable URL Slug
          </label>
          <div className="flex items-center overflow-hidden rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] focus-within:border-[#247BA0] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#247BA0]/15">
            <span className="border-r border-[#E7E5E0] bg-[#F1EFEA] px-2.5 py-2 font-mono text-xs text-[#50514F]/70">
              /m/
            </span>
            <input
              id={slugId}
              type="text"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              placeholder="payment-gateway"
              className="w-full bg-transparent px-2.5 py-2 font-mono text-sm text-[#50514F] placeholder:text-[#50514F]/45 focus:outline-none"
            />
          </div>
          <p className="mt-1.5 text-[11px] text-[#50514F]/70">
            Shareable base URL:{' '}
            <code className="rounded bg-[#F3F1EC] px-1 py-0.5 text-[#247BA0]">
              {window.location.origin}/m/{slug || 'slug'}
            </code>
          </p>
        </div>

        <div>
          <label htmlFor={targetUrlId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Pass-through Target URL (optional)
          </label>
          <Input
            id={targetUrlId}
            type="url"
            value={passthroughUrl}
            onChange={(e) => setPassthroughUrl(e.target.value)}
            placeholder="https://api.staging.example.com"
            className="w-full py-2 font-mono text-xs"
          />
          <p className="mt-1 text-[11px] text-[#50514F]/65">
            Base URL used when an endpoint has Pass-through enabled.
          </p>
        </div>

        <div>
          <label htmlFor={descId} className="mb-1.5 block text-xs font-medium text-[#50514F]">
            Description (optional)
          </label>
          <Textarea
            id={descId}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short note about this mock API..."
            className="w-full"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={saving}>
            {saving ? 'Saving...' : initial ? 'Save Changes' : 'Create Project'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
