import { CheckSquare, FileJson, Folder, Square, Terminal, Upload } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { Project } from '../types';
import { parseMultipleCurlCommands, toMockMethod } from '../utils/curl';
import {
  parsePostmanCollection,
  slugifyProjectName,
  type ParsedPostmanCollection,
} from '../utils/postman';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';
import { Input } from './ui/Input';

interface ImportPostmanModalProps {
  open: boolean;
  mode?: 'mock' | 'http';
  allowWorkspaceChoice?: boolean;
  activeProject: Project | null;
  onClose: () => void;
  onImport: (params: {
    destinationWorkspace: 'mock' | 'http';
    targetMode: 'current' | 'new';
    newProjectName: string;
    newProjectSlug: string;
    newProjectDescription: string;
    endpoints: ParsedPostmanCollection['endpoints'];
  }) => Promise<void>;
}

export function ImportPostmanModal({
  open,
  mode = 'mock',
  allowWorkspaceChoice = false,
  activeProject,
  onClose,
  onImport,
}: ImportPostmanModalProps) {
  const fileInputId = useId();
  const [workspaceChoice, setWorkspaceChoice] = useState<'mock' | 'http'>(mode);
  const [parsed, setParsed] = useState<ParsedPostmanCollection | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [targetMode, setTargetMode] = useState<'current' | 'new'>('current');
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectSlug, setNewProjectSlug] = useState('');
  const [pasteMode, setPasteMode] = useState(false);
  const [importSource, setImportSource] = useState<'postman' | 'curl'>('postman');
  const [rawPaste, setRawPaste] = useState('');
  const [rawCurl, setRawCurl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (open) {
      setWorkspaceChoice(mode);
      setParsed(null);
      setSelectedIds(new Set());
      setTargetMode(activeProject ? 'current' : 'new');
      setNewProjectName('');
      setNewProjectSlug('');
      setPasteMode(false);
      setImportSource('postman');
      setRawPaste('');
      setRawCurl('');
      setError(null);
      setImporting(false);
    }
  }, [open, activeProject]);

  const applyParsedCurl = (curlText: string) => {
    setError(null);
    try {
      const list = parseMultipleCurlCommands(curlText);
      const endpoints = list.map((item, idx) => ({
        id: `curl-${idx}-${item.method}-${item.path}`,
        folder: '',
        method: toMockMethod(item.method),
        path: item.path,
        name: item.name,
        rules: [],
        httpRequest: {
          folder: '',
          name: item.name,
          method: item.method,
          url: item.baseUrl,
          params: item.params,
          headers: item.headers,
          auth: item.auth,
          bodyType: item.bodyType,
          body: item.body,
          preRequestScript: '',
          testScript: '',
        },
      }));
      const result: ParsedPostmanCollection = {
        collectionName: 'Imported cURL Endpoints',
        description: 'Imported from cURL command(s)',
        folders: [],
        endpoints,
        exampleCount: 0,
      };
      setParsed(result);
      setSelectedIds(new Set(endpoints.map((ep) => ep.id)));
      setNewProjectName(result.collectionName);
      setNewProjectSlug(slugifyProjectName(result.collectionName));
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : 'Failed to parse cURL command.');
    }
  };

  const applyParsedJson = (rawText: string) => {
    setError(null);
    try {
      const result = parsePostmanCollection(rawText);
      setParsed(result);
      setSelectedIds(new Set(result.endpoints.map((ep) => ep.id)));
      setNewProjectName(result.collectionName);
      setNewProjectSlug(slugifyProjectName(result.collectionName));
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : 'Failed to parse Postman Collection.');
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    applyParsedJson(text);
  };

  const toggleEndpoint = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleAll = () => {
    if (!parsed) return;
    if (selectedIds.size === parsed.endpoints.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(parsed.endpoints.map((ep) => ep.id)));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed) return;
    const selectedEndpoints = parsed.endpoints.filter((ep) => selectedIds.has(ep.id));
    if (selectedEndpoints.length === 0) {
      setError('Select at least one endpoint to import.');
      return;
    }
    if (targetMode === 'new' && !newProjectName.trim()) {
      setError('Project name is required when creating a new project.');
      return;
    }

    const effectiveMode = allowWorkspaceChoice ? workspaceChoice : mode;
    if (effectiveMode === 'http' && !activeProject) {
      setError('Select or create a project first before importing to HTTP Client.');
      return;
    }

    setError(null);
    setImporting(true);
    try {
      await onImport({
        destinationWorkspace: effectiveMode,
        targetMode,
        newProjectName: newProjectName.trim(),
        newProjectSlug: newProjectSlug.trim() || slugifyProjectName(newProjectName),
        newProjectDescription: parsed.description,
        endpoints: selectedEndpoints,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import Postman Collection.');
    } finally {
      setImporting(false);
    }
  };

  const effectiveMode = allowWorkspaceChoice ? workspaceChoice : mode;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={effectiveMode === 'http' ? 'Import HTTP Requests (Postman / cURL)' : 'Import Endpoints (Postman / cURL)'}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5 p-6">
        {allowWorkspaceChoice && (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#50514F]">Import To</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E1DC] bg-[#F5F5F4] p-1">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceChoice('mock');
                  setError(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  workspaceChoice === 'mock'
                    ? 'bg-white text-[#50514F] shadow-xs'
                    : 'text-[#50514F]/65 hover:text-[#50514F]'
                }`}
              >
                Mock API Share
              </button>
              <button
                type="button"
                onClick={() => {
                  setWorkspaceChoice('http');
                  setError(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  workspaceChoice === 'http'
                    ? 'bg-white text-[#50514F] shadow-xs'
                    : 'text-[#50514F]/65 hover:text-[#50514F]'
                }`}
              >
                HTTP Client
              </button>
            </div>
          </div>
        )}
        <p className="text-xs leading-relaxed text-[#50514F]/70">
          Import endpoints from a Postman Collection (v2.0 / v2.1 JSON) or paste one or more cURL commands.
        </p>
        {!parsed ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E1DC] bg-[#F5F5F4] p-1">
              <button
                type="button"
                onClick={() => {
                  setImportSource('postman');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  importSource === 'postman'
                    ? 'bg-white text-[#50514F] shadow-xs'
                    : 'text-[#50514F]/65 hover:text-[#50514F]'
                }`}
              >
                <FileJson className="h-3.5 w-3.5 text-[#247BA0]" />
                Postman Collection
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportSource('curl');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  importSource === 'curl'
                    ? 'bg-white text-[#50514F] shadow-xs'
                    : 'text-[#50514F]/65 hover:text-[#50514F]'
                }`}
              >
                <Terminal className="h-3.5 w-3.5 text-[#247BA0]" />
                cURL Command
              </button>
            </div>

            {importSource === 'curl' ? (
              <div className="space-y-2">
                <textarea
                  value={rawCurl}
                  onChange={(e) => setRawCurl(e.target.value)}
                  rows={8}
                  placeholder={`curl -X POST 'https://api.example.com/v1/orders' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"item": "LAPTOP"}'`}
                  className="w-full rounded-lg border border-[#E2E1DC] bg-[#F5F5F4]/60 p-3 font-mono text-xs text-[#50514F] focus:border-[#247BA0] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#247BA0]/20"
                />
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#50514F]/60">
                    Supports single or multiple cURL commands.
                  </span>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => applyParsedCurl(rawCurl)}
                    disabled={!rawCurl.trim()}
                  >
                    Parse cURL
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {!pasteMode ? (
                  <label
                    htmlFor={fileInputId}
                    onDragOver={(e) => {
                      e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleFileChange(e.dataTransfer.files?.[0]);
                    }}
                    className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#D6D3CD] bg-[#FAF9F6] px-6 py-8 text-center transition hover:border-[#247BA0] hover:bg-[#247BA0]/[0.03]"
                  >
                    <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#247BA0]/10 text-[#247BA0]">
                      <Upload className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-medium text-[#50514F]">
                      Click to choose or drop Postman <code className="font-mono">.json</code> file
                    </p>
                    <p className="mt-1 text-xs text-[#50514F]/60">
                      In Postman: Collection &rarr; Export &rarr; Collection v2.1 (recommended)
                    </p>
                    <input
                      id={fileInputId}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => handleFileChange(e.target.files?.[0])}
                    />
                  </label>
                ) : (
                  <div className="space-y-2">
                    <textarea
                      value={rawPaste}
                      onChange={(e) => setRawPaste(e.target.value)}
                      rows={8}
                      placeholder="Paste Postman Collection JSON here..."
                      className="w-full rounded-lg border border-[#E2E1DC] bg-[#F5F5F4]/60 p-3 font-mono text-xs text-[#50514F] focus:border-[#247BA0] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#247BA0]/20"
                    />
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => applyParsedJson(rawPaste)}
                        disabled={!rawPaste.trim()}
                      >
                        Parse JSON
                      </Button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setPasteMode((p) => !p);
                      setError(null);
                    }}
                    className="text-xs font-medium text-[#247BA0] hover:underline"
                  >
                    {pasteMode ? 'Or upload a .json file instead' : 'Or paste collection JSON'}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Summary banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E1DC] bg-[#FAF9F6] px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileJson className="h-4 w-4 shrink-0 text-[#247BA0]" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[#50514F]">
                    {parsed.collectionName}
                  </div>
                  <div className="text-[11px] text-[#50514F]/65">
                    {parsed.endpoints.length} endpoints &middot; {parsed.folders.length} folders
                    {parsed.exampleCount > 0 && ` · ${parsed.exampleCount} saved responses`}
                  </div>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  setParsed(null);
                  setError(null);
                }}
              >
                Choose another file
              </Button>
            </div>

            {/* Target selection (MockShare only) */}
            {effectiveMode === 'mock' && (
              <div className="space-y-2.5">
              <span className="block text-xs font-medium text-[#50514F]">Import Destination</span>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E1DC] bg-[#F5F5F4] p-1">
                <button
                  type="button"
                  disabled={!activeProject}
                  onClick={() => setTargetMode('current')}
                  title={activeProject ? `Current Project (${activeProject.name})` : 'No active project'}
                  className={`min-w-0 truncate rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    targetMode === 'current'
                      ? 'bg-white text-[#50514F] shadow-xs'
                      : 'text-[#50514F]/65 hover:text-[#50514F]'
                  } disabled:opacity-40`}
                >
                  Current Project{activeProject ? ` (${activeProject.name})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('new')}
                  className={`min-w-0 truncate rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    targetMode === 'new'
                      ? 'bg-white text-[#50514F] shadow-xs'
                      : 'text-[#50514F]/65 hover:text-[#50514F]'
                  }`}
                >
                  Create New Project
                </button>
              </div>

              {targetMode === 'new' && (
                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                      Project Name
                    </label>
                    <Input
                      value={newProjectName}
                      onChange={(e) => {
                        setNewProjectName(e.target.value);
                        setNewProjectSlug(slugifyProjectName(e.target.value));
                      }}
                      placeholder="My Imported API"
                      className="w-full py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#50514F]">
                      Shareable URL Slug
                    </label>
                    <div className="flex items-center overflow-hidden rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] focus-within:border-[#247BA0] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#247BA0]/15">
                      <span className="border-r border-[#E7E5E0] bg-[#F1EFEA] px-2.5 py-2 font-mono text-xs text-[#50514F]/70">
                        /m/
                      </span>
                      <input
                        type="text"
                        value={newProjectSlug}
                        onChange={(e) => setNewProjectSlug(e.target.value)}
                        placeholder="my-imported-api"
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-sm text-[#50514F] placeholder:text-[#50514F]/45 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
              </div>
            )}

            {/* Endpoints preview list */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#50514F]">
                  Endpoints ({selectedIds.size} / {parsed.endpoints.length} selected)
                </span>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="text-[11px] font-medium text-[#247BA0] hover:underline"
                >
                  {selectedIds.size === parsed.endpoints.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-xl border border-[#E2E1DC] bg-white divide-y divide-[#F3F1EC]">
                {parsed.endpoints.map((ep) => {
                  const checked = selectedIds.has(ep.id);
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => toggleEndpoint(ep.id)}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-[#FAF9F6]"
                    >
                      {checked ? (
                        <CheckSquare className="h-4 w-4 shrink-0 text-[#247BA0]" />
                      ) : (
                        <Square className="h-4 w-4 shrink-0 text-[#50514F]/35" />
                      )}
                      <div className="flex w-14 shrink-0 justify-center">
                        <MethodBadge method={ep.method} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-[#50514F]">{ep.name}</div>
                        <div className="truncate font-mono text-[11px] text-[#50514F]/65">
                          {ep.path}
                        </div>
                      </div>
                      {ep.folder && (
                        <span className="inline-flex max-w-[140px] shrink-0 items-center gap-1 truncate rounded bg-[#F5F5F4] px-1.5 py-0.5 text-[10px] text-[#50514F]/75">
                          <Folder className="h-2.5 w-2.5 shrink-0 text-[#247BA0]" />
                          <span className="truncate">{ep.folder}</span>
                        </span>
                      )}
                      {ep.rules.length > 0 && (
                        <span className="shrink-0 rounded bg-[#70C1B3]/18 px-1.5 py-0.5 text-[10px] font-medium text-[#265C53]">
                          {ep.rules.length} resp
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {error && (
          <p className="rounded-lg bg-[#F25F5C]/12 px-3 py-2 text-xs text-[#C63835]">{error}</p>
        )}

        <div className="flex justify-end gap-2 border-t border-[#EFECE6] pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={importing}>
            Cancel
          </Button>
          {parsed && (
            <Button
              type="submit"
              variant="primary"
              disabled={importing || selectedIds.size === 0}
            >
              {importing
                ? 'Importing...'
                : `Import ${selectedIds.size} Endpoint${selectedIds.size === 1 ? '' : 's'}`}
            </Button>
          )}
        </div>
      </form>
    </ModalDialog>
  );
}
