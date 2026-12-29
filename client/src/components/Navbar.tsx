import {
  Activity,
  Check,
  Copy,
  Download,
  Edit3,
  FolderPlus,
  HelpCircle,
  Layers,
  Menu,
  Send,
  Settings,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Project } from '../types';
import { Button } from './ui/Button';
import { Dropdown } from './ui/Dropdown';
import { SegmentedControl } from './ui/SegmentedControl';

interface NavbarProps {
  projects: Project[];
  activeProject: Project | null;
  activeProjectId: string;
  mainTab: 'endpoints' | 'logs';
  workspaceMode: 'mock' | 'http';
  sidebarOpen: boolean;
  logsCount: number;
  copiedUrl: boolean;
  shareableBaseUrl: string;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
  onEditProject: () => void;
  onDeleteProject: () => void;
  onCopyUrl: () => void;
  onTabChange: (tab: 'endpoints' | 'logs') => void;
  onWorkspaceModeChange: (mode: 'mock' | 'http') => void;
  onImportHttpPostman?: () => void;
  onExportHttpPostman?: () => void;
  onOpenShareLan?: () => void;
  onToggleSidebar: () => void;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
  userSlot?: ReactNode;
}

export function Navbar({
  projects,
  activeProject,
  activeProjectId,
  mainTab,
  workspaceMode,
  sidebarOpen,
  logsCount,
  copiedUrl,
  shareableBaseUrl,
  onSelectProject,
  onNewProject,
  onEditProject,
  onDeleteProject,
  onCopyUrl,
  onTabChange,
  onWorkspaceModeChange,
  onImportHttpPostman,
  onExportHttpPostman,
  onOpenShareLan,
  onToggleSidebar,
  onOpenGuide,
  onOpenSettings,
  userSlot,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  return (
    <header className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 border-b border-[#E0E1DF] bg-white px-4 py-2 lg:h-14 lg:flex-nowrap lg:px-5 lg:py-0">
      <div className="flex min-w-0 items-center gap-2.5 lg:gap-3.5">
        <div ref={menuRef} className="relative">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Switch application mode"
            aria-expanded={menuOpen}
            title="Switch between MockShare and HTTP Client"
          >
            <Menu className="h-4 w-4 text-[#50514F]" />
          </Button>

          {menuOpen && (
            <div className="absolute left-0 top-full z-50 mt-1.5 w-56 rounded-xl border border-[#E7E5E0] bg-white p-1.5 shadow-[0_12px_32px_rgba(80,81,79,0.14)]">
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#50514F]/55">
                Workspace Mode
              </div>
              <button
                type="button"
                onClick={() => {
                  onWorkspaceModeChange('mock');
                  onTabChange('endpoints');
                  setMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                  workspaceMode === 'mock'
                    ? 'bg-[#247BA0]/10 text-[#247BA0]'
                    : 'text-[#50514F] hover:bg-[#F5F5F4]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5" />
                  MockShare
                </span>
                {workspaceMode === 'mock' && <Check className="h-3.5 w-3.5 text-[#247BA0]" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  onWorkspaceModeChange('http');
                  onTabChange('endpoints');
                  setMenuOpen(false);
                }}
                className={`mt-0.5 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                  workspaceMode === 'http'
                    ? 'bg-[#247BA0]/10 text-[#247BA0]'
                    : 'text-[#50514F] hover:bg-[#F5F5F4]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Send className="h-3.5 w-3.5" />
                  HTTP Client
                </span>
                {workspaceMode === 'http' && <Check className="h-3.5 w-3.5 text-[#247BA0]" />}
              </button>

              {workspaceMode === 'mock' && mainTab === 'endpoints' && activeProject && (
                <>
                  <div className="my-1.5 border-t border-[#EFECE6]" />
                  <button
                    type="button"
                    onClick={() => {
                      onToggleSidebar();
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#50514F]/80 transition hover:bg-[#F5F5F4]"
                  >
                    <span>{sidebarOpen ? 'Hide Endpoints List' : 'Show Endpoints List'}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <img
            src="/logo.png"
            alt="MockShare"
            className="h-7 w-7 shrink-0 select-none"
            draggable={false}
          />
          <span className="text-sm font-semibold tracking-tight text-[#50514F]">MockShare</span>
        </div>

        <div className="h-4 w-px bg-[#E0E1DF]" />

        <div data-tour="project-bar" className="flex min-w-0 items-center gap-1.5">
          <Dropdown
            ariaLabel="Select Mock Project"
            value={activeProjectId}
            onChange={onSelectProject}
            triggerClassName="bg-[#F5F5F4] font-medium max-w-[190px] xl:max-w-[240px]"
            options={projects.map((p) => ({
              value: p.id,
              label: `${p.name} (/m/${p.slug})`,
            }))}
          />

          <Button variant="secondary" size="sm" onClick={onNewProject} title="New Project">
            <FolderPlus className="h-3.5 w-3.5 text-[#247BA0]" />
            New
          </Button>

          {activeProject && (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={onEditProject}
                title="Edit Project"
                aria-label="Edit Project"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onDeleteProject}
                title="Delete Project"
                aria-label="Delete Project"
                className="hover:bg-[#F25F5C]/12 hover:text-[#F25F5C]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex min-w-0 shrink-0 items-center gap-2.5">
        {activeProject && workspaceMode === 'http' && (
          <div className="flex items-center gap-1.5">
            {onImportHttpPostman && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onImportHttpPostman}
                title="Import Postman Collection or cURL into HTTP Client"
              >
                <Upload className="h-3.5 w-3.5 text-[#247BA0]" />
                Import
              </Button>
            )}
            {onExportHttpPostman && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onExportHttpPostman}
                title="Export HTTP Client Requests as Postman Collection (.json)"
              >
                <Download className="h-3.5 w-3.5 text-[#247BA0]" />
                Export
              </Button>
            )}
          </div>
        )}
        {activeProject && workspaceMode === 'mock' && (
          <div className="flex items-center gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-[#E0E1DF] bg-[#F5F5F4] px-2.5 py-1">
              <span className="hidden text-[11px] font-medium text-[#50514F]/65 xl:inline">
                Base URL
              </span>
              <code className="max-w-[180px] truncate font-mono text-xs text-[#247BA0] xl:max-w-[260px]">
                {shareableBaseUrl}
              </code>
              <Button
                variant="ghost"
                size="icon"
                onClick={onCopyUrl}
                title="Copy shareable base URL"
                className="shrink-0 p-1"
              >
                {copiedUrl ? (
                  <Check className="h-3.5 w-3.5 text-[#70C1B3]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>
            {onOpenShareLan && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenShareLan}
                title="Share Mock API on same Wi-Fi / LAN"
              >
                <Share2 className="h-3.5 w-3.5 text-[#247BA0]" />
                Share
              </Button>
            )}
          </div>
        )}

        <div data-tour="logs-tab">
          <SegmentedControl
            value={mainTab}
            onChange={onTabChange}
            options={[
              {
                value: 'endpoints',
                label:
                  workspaceMode === 'http' ? (
                    <>
                      <Send className="h-3.5 w-3.5 text-[#247BA0]" />
                      HTTP Client
                    </>
                  ) : (
                    <>
                      <Layers className="h-3.5 w-3.5" />
                      Endpoints
                    </>
                  ),
              },
              {
                value: 'logs',
                label: (
                  <>
                    <Activity className="h-3.5 w-3.5 text-[#70C1B3]" />
                    Live Logs
                    {logsCount > 0 && (
                      <span className="rounded-full bg-[#70C1B3]/25 px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-[#265C53]">
                        {logsCount}
                      </span>
                    )}
                  </>
                ),
              },
            ]}
          />
        </div>

        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenGuide}
          title="User Guide"
          aria-label="User Guide"
        >
          <HelpCircle className="h-4 w-4 text-[#247BA0]" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenSettings}
          title="Server Port Settings"
          aria-label="Server Port Settings"
        >
          <Settings className="h-4 w-4 text-[#50514F]" />
        </Button>

        {userSlot && (
          <div className="flex items-center border-l border-[#E0E1DF] pl-3">
            {userSlot}
          </div>
        )}
      </div>
    </header>
  );
}
