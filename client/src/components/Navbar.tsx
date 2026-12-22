import {
  Activity,
  Check,
  Copy,
  Edit3,
  FolderPlus,
  HelpCircle,
  Layers,
  Menu,
  Server,
  Settings,
  Trash2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Project } from '../types';
import { Button } from './ui/Button';
import { Dropdown } from './ui/Dropdown';
import { SegmentedControl } from './ui/SegmentedControl';

interface NavbarProps {
  projects: Project[];
  activeProject: Project | null;
  activeProjectId: string;
  mainTab: 'endpoints' | 'logs';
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
  onToggleSidebar,
  onOpenGuide,
  onOpenSettings,
  userSlot,
}: NavbarProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0E1DF] bg-white px-4 py-2.5 lg:flex-nowrap lg:px-5">
      <div className="flex min-w-0 items-center gap-2.5 lg:gap-3.5">
        {mainTab === 'endpoints' && activeProject && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleSidebar}
            aria-label={sidebarOpen ? 'Hide endpoints list' : 'Show endpoints list'}
            aria-expanded={sidebarOpen}
            title={sidebarOpen ? 'Hide endpoints list' : 'Show endpoints list'}
          >
            <Menu className="h-4 w-4 text-[#50514F]" />
          </Button>
        )}

        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#50514F] text-white shadow-xs">
            <Server className="h-3.5 w-3.5 text-[#70C1B3]" />
          </div>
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
        {activeProject && (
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
        )}

        <div data-tour="logs-tab">
          <SegmentedControl
            value={mainTab}
            onChange={onTabChange}
            options={[
              {
                value: 'endpoints',
                label: (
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
