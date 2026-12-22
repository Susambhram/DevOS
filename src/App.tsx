import {
  Bot,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  CloudUpload,
  Code2,
  Cpu,
  Download,
  FolderPlus,
  GitBranch,
  Hammer,
  KeyRound,
  Laptop,
  Layers,
  Menu,
  MessageSquare,
  Package,
  ShieldCheck,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { type ComponentType, useCallback, useEffect, useState } from 'react';
import type { ApprovalRequest, DevOSView, ProjectSummary, ProviderConfig } from '../shared/types.ts';
import { AgentsView } from './components/AgentsView.tsx';
import { AppBuilderView } from './components/AppBuilderView.tsx';
import { ApprovalsView } from './components/ApprovalsView.tsx';
import { CompanionView } from './components/CompanionView.tsx';
import { DependenciesView } from './components/DependenciesView.tsx';
import { DeploymentsView } from './components/DeploymentsView.tsx';
import { GatewayView } from './components/GatewayView.tsx';
import { GithubView } from './components/GithubView.tsx';
import { PromptPlaygroundView } from './components/PromptPlaygroundView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { PWAStatusBanners } from './components/PWAStatusBanners.tsx';
import { RuntimeView } from './components/RuntimeView.tsx';
import { TrackerView } from './components/TrackerView.tsx';
import { WorkspaceIDE } from './components/WorkspaceIDE.tsx';
import { apiRequest } from './lib/api.ts';

interface NavItem {
  id: DevOSView;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'builder', label: 'Build apps', icon: Hammer },
  { id: 'prompt', label: 'Chat', icon: MessageSquare },
  { id: 'ide', label: 'Code', icon: Code2 },
  { id: 'agents', label: 'Agents', icon: Bot },
];

const TOOL_NAV: NavItem[] = [
  { id: 'dependencies', label: 'Dependencies', icon: Package },
  { id: 'runtime', label: 'Runtime & Logs', icon: Terminal },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'github', label: 'GitHub Sync', icon: GitBranch },
  { id: 'deployments', label: 'Deployments', icon: CloudUpload },
  { id: 'companion', label: 'Local Companion', icon: Laptop },
  { id: 'tracker', label: 'Build Tracker', icon: ClipboardCheck },
];

export default function App() {
  const [view, setView] = useState<DevOSView>('builder');
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [pendingApprovals, setPendingApprovals] = useState<number>(0);
  const [readyProviders, setReadyProviders] = useState<{ ready: number; total: number }>({ ready: 0, total: 0 });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toolsExpanded, setToolsExpanded] = useState(false);

  const [newProjOpen, setNewProjOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjTemplate, setNewProjTemplate] = useState<ProjectSummary['template']>('react-vite');
  const [createError, setCreateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProjects = useCallback(async () => {
    try {
      const res = await apiRequest<{ projects: ProjectSummary[] }>('/api/projects');
      setProjects(res.projects);
      setActiveProjectId((prev) => prev || res.projects[0]?.id || '');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadApprovalCount = useCallback(async () => {
    try {
      const res = await apiRequest<{ approvals: ApprovalRequest[] }>('/api/approvals');
      setPendingApprovals(res.approvals.filter((a) => a.status === 'pending').length);
    } catch {
      // ignore
    }
  }, []);

  const loadProviderHealth = useCallback(async () => {
    try {
      const res = await apiRequest<{ providers: ProviderConfig[] }>('/api/gateway/state');
      const ready = res.providers.filter((p) => p.status === 'connected' && p.enabled).length;
      setReadyProviders({ ready, total: res.providers.length });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadProjects();
    void loadApprovalCount();
    void loadProviderHealth();
  }, [loadProjects, loadApprovalCount, loadProviderHealth]);

  useEffect(() => {
    if (TOOL_NAV.some((t) => t.id === view)) {
      setToolsExpanded(true);
    }
    if (view === 'gateway' || view === 'builder' || view === 'prompt') {
      void loadProviderHealth();
    }
  }, [view, loadProviderHealth]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];

  const handleSelectView = (next: DevOSView) => {
    setView(next);
    setMobileNavOpen(false);
  };

  const handleCreateProject = async () => {
    setCreateError(null);
    try {
      const res = await apiRequest<{ project: ProjectSummary }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: newProjName,
          description: newProjDesc,
          template: newProjTemplate,
        }),
      });
      await loadProjects();
      setActiveProjectId(res.project.id);
      setNewProjOpen(false);
      setNewProjName('');
      setNewProjDesc('');
      setView('ide');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create project.');
    }
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-[#0E1116]">
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        <div className="flex items-center justify-between px-2">
          <button
            type="button"
            onClick={() => handleSelectView('builder')}
            className="flex items-center gap-2 text-sm font-bold tracking-tight text-[#E6EAF2]"
          >
            <Layers className="h-4 w-4 text-[#3B82F6]" />
            <span>DevOS</span>
            <span className="font-mono text-[10px] font-medium text-[#60A5FA]">FREE</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded p-1 text-[#8A94A6] hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-0.5" aria-label="Primary studio navigation">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectView(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1A2438] text-[#E6EAF2]'
                    : 'text-[#98A2B3] hover:bg-[#151A24] hover:text-[#E6EAF2]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#60A5FA]' : 'text-[#667085]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-0.5 border-t border-[#1A202B] pt-3">
          <button
            type="button"
            onClick={() => handleSelectView('gateway')}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              view === 'gateway'
                ? 'bg-[#1A2438] text-[#E6EAF2]'
                : 'text-[#98A2B3] hover:bg-[#151A24] hover:text-[#E6EAF2]'
            }`}
          >
            <Cpu className={`h-4 w-4 shrink-0 ${view === 'gateway' ? 'text-[#60A5FA]' : 'text-[#667085]'}`} />
            <span>API keys &amp; models</span>
          </button>
        </div>

        <div className="space-y-0.5 border-t border-[#1A202B] pt-3">
          <button
            type="button"
            onClick={() => setToolsExpanded((x) => !x)}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#667085] hover:text-[#CBD2DF]"
          >
            <span className="flex items-center gap-2">
              <Wrench className="h-3.5 w-3.5" />
              <span>Tools</span>
            </span>
            {toolsExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>

          {toolsExpanded && (
            <div className="space-y-0.5 pt-1">
              {TOOL_NAV.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectView(item.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1A2438] text-[#E6EAF2]'
                        : 'text-[#8A94A6] hover:bg-[#151A24] hover:text-[#E6EAF2]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#60A5FA]' : 'text-[#5C6678]'}`} />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'approvals' && pendingApprovals > 0 && (
                      <span className="font-mono text-[10px] font-semibold text-[#F59E0B] tabular-nums">
                        {pendingApprovals}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[#1A202B] p-2.5">
        <button
          type="button"
          onClick={() => handleSelectView('gateway')}
          className="flex w-full items-center justify-between rounded-lg border border-[#1E2430] bg-[#0B0D11] px-3 py-2 text-left text-[11px] hover:border-[#2E3A52] transition-colors"
        >
          <span className="text-[#CBD2DF]">Free models</span>
          <span className="font-mono text-[#6EE7B7] tabular-nums">
            {readyProviders.ready}/{readyProviders.total || 0} ready
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#0B0D11] text-[#E6EAF2]">
      {/* Left Persistent Studio Rail (Desktop) */}
      <aside className="hidden w-[216px] shrink-0 border-r border-[#1E2430] lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Rail */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[236px] border-r border-[#1E2430] shadow-2xl">{renderSidebarContent()}</div>
          <button
            type="button"
            className="flex-1 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation backdrop"
          />
        </div>
      )}

      {/* Right Main Column (Top Bar + Active Studio Viewport) */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#1E2430] bg-[#0E1116] px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded p-1.5 text-[#98A2B3] hover:bg-[#191F2B] hover:text-white lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            {activeProject && (
              <div className="flex min-w-0 items-center gap-1.5">
                <select
                  value={activeProject.id}
                  onChange={(e) => setActiveProjectId(e.target.value)}
                  aria-label="Active workspace project"
                  className="max-w-[180px] truncate rounded-md border border-[#262D3B] bg-[#0B0D11] px-2.5 py-1 text-xs font-mono text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none sm:max-w-[220px]"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setNewProjOpen(true)}
                  className="rounded-md p-1.5 text-[#8A94A6] hover:bg-[#191F2B] hover:text-[#E6EAF2] shrink-0"
                  title="Create new workspace project"
                >
                  <FolderPlus className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setView('gateway')}
              className="hidden items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-xs font-medium text-[#CBD2DF] hover:bg-[#1E2534] hover:text-white sm:inline-flex whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Get API key</span>
            </button>

            {activeProject && (view === 'builder' || view === 'ide') && (
              <a
                href={`/api/projects/${encodeURIComponent(activeProject.id)}/export`}
                download
                className="hidden items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-xs font-medium text-[#CBD2DF] hover:bg-[#1E2534] hover:text-white md:inline-flex whitespace-nowrap"
                title="Download active project as ZIP"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Save .zip</span>
              </a>
            )}

            <PWAInstallButton />
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto bg-[#0B0D11]">
          {loading ? (
            <div className="flex h-full items-center justify-center text-xs text-[#667085]">
              Loading DevOS...
            </div>
          ) : !activeProject ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
              <p className="text-sm text-[#98A2B3]">No projects exist yet.</p>
              <button
                type="button"
                onClick={() => setNewProjOpen(true)}
                className="rounded-md bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB]"
              >
                Create First Project
              </button>
            </div>
          ) : view === 'builder' ? (
            <div className="h-full overflow-hidden">
              <AppBuilderView
                activeProject={activeProject}
                onProjectCreated={async (proj) => {
                  await loadProjects();
                  setActiveProjectId(proj.id);
                }}
                onOpenInIDE={(projectId) => {
                  setActiveProjectId(projectId);
                  setView('ide');
                }}
              />
            </div>
          ) : view === 'prompt' ? (
            <div className="h-full overflow-hidden">
              <PromptPlaygroundView onOpenGateway={() => setView('gateway')} />
            </div>
          ) : view === 'ide' ? (
            <div className="h-full overflow-hidden">
              <WorkspaceIDE
                project={activeProject}
                onApprovalCreated={() => void loadApprovalCount()}
                onNavigateView={(next) => setView(next)}
              />
            </div>
          ) : view === 'agents' ? (
            <AgentsView
              project={activeProject}
              onApprovalCreated={() => void loadApprovalCount()}
              onNavigateView={(next) => setView(next)}
            />
          ) : view === 'gateway' ? (
            <GatewayView />
          ) : view === 'dependencies' ? (
            <DependenciesView
              project={activeProject}
              onApprovalCreated={() => void loadApprovalCount()}
              onNavigateApprovals={() => setView('approvals')}
            />
          ) : view === 'runtime' ? (
            <RuntimeView
              project={activeProject}
              onApprovalCreated={() => void loadApprovalCount()}
              onNavigateApprovals={() => setView('approvals')}
            />
          ) : view === 'approvals' ? (
            <ApprovalsView onApprovalsUpdated={() => void loadApprovalCount()} />
          ) : view === 'github' ? (
            <GithubView project={activeProject} />
          ) : view === 'deployments' ? (
            <DeploymentsView project={activeProject} />
          ) : view === 'companion' ? (
            <CompanionView />
          ) : (
            <TrackerView />
          )}
        </main>
      </div>

      {/* Create Project Modal */}
      {newProjOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-[#1E2430] bg-[#0F1218] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E2430] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#E6EAF2]">Create Workspace Project</h2>
              <button
                type="button"
                onClick={() => setNewProjOpen(false)}
                className="text-[#98A2B3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              <div>
                <label className="block text-xs text-[#98A2B3]">Project Name</label>
                <input
                  type="text"
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="billing-service"
                  className="mt-1 w-full rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-2 text-xs font-mono text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[#98A2B3]">Template</label>
                <select
                  value={newProjTemplate}
                  onChange={(e) => setNewProjTemplate(e.target.value as ProjectSummary['template'])}
                  className="mt-1 w-full rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-2 text-xs text-[#E6EAF2]"
                >
                  <option value="react-vite">Web App (Previewable)</option>
                  <option value="node-express-ts">Node.js Service</option>
                  <option value="python-cli">Python CLI</option>
                  <option value="blank">Blank Workspace</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#98A2B3]">Description (optional)</label>
                <input
                  type="text"
                  value={newProjDesc}
                  onChange={(e) => setNewProjDesc(e.target.value)}
                  placeholder="Short purpose of this project"
                  className="mt-1 w-full rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-2 text-xs text-[#E6EAF2]"
                />
              </div>
              {createError && <p className="text-xs text-[#FCA5A5]">{createError}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#1E2430] px-5 py-3">
              <button
                type="button"
                onClick={() => setNewProjOpen(false)}
                className="rounded border border-[#262D3B] px-3 py-1.5 text-xs text-[#CBD2DF] hover:bg-[#191F2B]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleCreateProject()}
                className="rounded bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
              >
                Create Project
              </button>
            </div>
          </div>
        </div>
      )}

      <PWAStatusBanners />
    </div>
  );
}
