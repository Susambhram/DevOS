import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  Code2,
  Download,
  Eye,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  XCircle,
} from 'lucide-react';
import { type DragEvent, useCallback, useEffect, useState } from 'react';
import type { AppBuildResult, ModelEntry, ProjectSummary, ReferenceAttachment, VerificationCheck } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import { processUploadedFile, ReferencePicker, toGatewayAttachments } from './ReferencePicker.tsx';

interface AppBuilderViewProps {
  activeProject: ProjectSummary;
  onProjectCreated: (project: ProjectSummary) => Promise<void>;
  onOpenInIDE: (projectId: string) => void;
}

const QUICK_IDEAS = [
  'Dark expense tracker with categories, totals, and search',
  'Pomodoro focus timer with task list and session counter',
  'Habit tracker grid with weekly streaks saved locally',
];

export function AppBuilderView({ activeProject, onProjectCreated, onOpenInIDE }: AppBuilderViewProps) {
  const [prompt, setPrompt] = useState('');
  const [template, setTemplate] = useState<'web-app' | 'node-api'>('web-app');
  const [buildMode, setBuildMode] = useState<'create' | 'edit'>('create');
  const [building, setBuilding] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AppBuildResult[]>([]);
  const [selected, setSelected] = useState<AppBuildResult | null>(null);
  const [activeChecks, setActiveChecks] = useState<VerificationCheck[] | null>(null);
  const [rightTab, setRightTab] = useState<'preview' | 'checks'>('preview');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [modelOverride, setModelOverride] = useState('');
  const [attachments, setAttachments] = useState<ReferenceAttachment[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiRequest<{ builds: AppBuildResult[] }>('/api/builder/history');
      setHistory(res.builds);
      setSelected((prev) => prev ?? res.builds[0] ?? null);
    } catch {
      // silent
    }
  }, []);

  const loadModels = useCallback(async () => {
    try {
      const res = await apiRequest<{ models: ModelEntry[] }>('/api/gateway/state');
      setModels(res.models.filter((m) => m.enabled));
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    void loadModels();
  }, [loadHistory, loadModels]);

  // Allow Esc key to exit fullscreen preview naturally
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const previewProject = selected?.project ?? activeProject;
  const displayedChecks = activeChecks ?? (selected?.project.id === previewProject.id ? selected.checks : []);
  const passedCount = displayedChecks.filter((c) => c.passed).length;

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (trimmed.length < 5 || building) {
      if (trimmed.length < 5) setError('Describe the app you want to build (at least 5 characters).');
      return;
    }
    setBuilding(true);
    setError(null);
    setActiveChecks(null);
    try {
      const editingTarget = buildMode === 'edit' ? selected?.project : null;
      const gatewayAttachments = toGatewayAttachments(attachments);
      const res = await apiRequest<{ result: AppBuildResult }>('/api/builder/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: trimmed,
          template: editingTarget ? (editingTarget.runtime === 'static' ? 'web-app' : 'node-api') : template,
          ...(editingTarget ? { existingProjectId: editingTarget.id } : {}),
          ...(modelOverride ? { modelIdOverride: modelOverride } : {}),
          ...(gatewayAttachments.length > 0 ? { attachments: gatewayAttachments } : {}),
        }),
      });
      await onProjectCreated(res.result.project);
      setSelected(res.result);
      setPrompt('');
      setAttachments([]);
      setPreviewKey((k) => k + 1);
      await loadHistory();
      setRightTab(res.result.project.runtime === 'static' ? 'preview' : 'checks');
      setIsFullscreen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'App generation failed.');
    } finally {
      setBuilding(false);
    }
  };

  const handleDropFiles = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;
    setError(null);
    try {
      const added: ReferenceAttachment[] = [];
      for (const file of files) {
        const res = await processUploadedFile(file, 'upload');
        added.push(res.attachment);
        if (res.project) await onProjectCreated(res.project);
      }
      setAttachments((prev) => [...prev, ...added].slice(0, 10));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read dropped file.');
    }
  };

  const handleVerify = async (projectId: string) => {
    setVerifying(true);
    setError(null);
    try {
      const res = await apiRequest<{ checks: VerificationCheck[]; allPassed: boolean }>(
        `/api/builder/verify/${encodeURIComponent(projectId)}`,
        { method: 'POST' },
      );
      setActiveChecks(res.checks);
      if (selected && selected.project.id === projectId) {
        setSelected({ ...selected, checks: res.checks, allPassed: res.allPassed });
      }
      setRightTab('checks');
      setPreviewKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const renderChecksPanel = () => (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2430] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EAF2]">Automated Verification · {previewProject.name}</h2>
            <p className="mt-0.5 text-xs text-[#8A94A6]">
              Syntax (node --check), JSON validity, HTML asset links, and unit tests.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {displayedChecks.length > 0 && (
              <span
                className={`font-mono text-xs font-medium tabular-nums ${
                  passedCount === displayedChecks.length ? 'text-[#6EE7B7]' : 'text-[#F59E0B]'
                }`}
              >
                {passedCount}/{displayedChecks.length} passed
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleVerify(previewProject.id)}
              disabled={verifying}
              className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
              <span>{verifying ? 'Checking...' : 'Run Checks'}</span>
            </button>
          </div>
        </div>

        {displayedChecks.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#262D3B] bg-[#0F1218] p-10 text-center space-y-3">
            <p className="text-xs text-[#8A94A6]">No checks have been run on {previewProject.name} yet.</p>
            <button
              type="button"
              onClick={() => void handleVerify(previewProject.id)}
              disabled={verifying}
              className="rounded-md bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB]"
            >
              Run Automated Checks
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#1E2430] rounded-lg border border-[#1E2430] bg-[#0F1218]">
            {displayedChecks.map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-4 px-4 py-3 text-xs">
                <div className="flex min-w-0 items-start gap-2.5">
                  {c.passed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                  )}
                  <div className="min-w-0">
                    <div className="font-mono text-[#E6EAF2] truncate">{c.target}</div>
                    <div className="mt-0.5 text-[11px] text-[#8A94A6] break-words">{c.detail}</div>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[10px] uppercase text-[#667085]">{c.category}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const renderPreviewSurface = () => {
    if (previewProject.runtime === 'static') {
      const widthClass =
        viewport === 'mobile'
          ? 'w-[390px] max-w-full rounded-xl border border-[#262D3B] shadow-2xl'
          : viewport === 'tablet'
            ? 'w-[768px] max-w-full rounded-xl border border-[#262D3B] shadow-2xl'
            : 'w-full';
      return (
        <div
          className={`flex h-full w-full justify-center overflow-hidden ${
            viewport === 'desktop' ? 'bg-[#0d1117]' : 'bg-[#07090D] p-4'
          }`}
        >
          <iframe
            key={`${previewProject.id}-${previewKey}`}
            title={`${previewProject.name} preview`}
            src={`/api/preview/${previewProject.id}/index.html`}
            sandbox="allow-scripts allow-same-origin"
            className={`h-full bg-[#0d1117] transition-all ${widthClass} ${viewport === 'desktop' ? 'border-0' : ''}`}
          />
        </div>
      );
    }
    return renderChecksPanel();
  };

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[#0B0D11]">
      {/* Left Clean Prompt Column (like a focused build studio) */}
      <aside className="flex w-full shrink-0 flex-col border-r border-[#1E2430] bg-[#0E1116] lg:w-[390px]">
        {/* Feed / History */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {history.length === 0 && !building ? (
            <div className="pt-8 space-y-5">
              <div className="space-y-2">
                <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">
                  What do you want to build?
                </h1>
                <p className="text-xs leading-relaxed text-[#8A94A6]">
                  Describe an app below. DevOS generates all files, runs automated checks, auto-repairs errors, and opens the live preview full screen.
                </p>
              </div>
              <div className="space-y-2">
                {QUICK_IDEAS.map((idea, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setPrompt(idea);
                      setTemplate('web-app');
                    }}
                    className="block w-full rounded-lg border border-[#1E2430] bg-[#131720] px-3.5 py-2.5 text-left text-xs text-[#CBD2DF] hover:border-[#2E3A52] hover:bg-[#171C27] transition-colors"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {building && (
                <div className="rounded-lg border border-[#3B82F6]/30 bg-[#3B82F6]/10 p-4 text-xs text-[#BFDBFE] space-y-1">
                  <div className="font-medium">Building & testing your app...</div>
                  <div className="text-[11px] text-[#93C5FD]/80">
                    Generating files, checking syntax & links, and launching fullscreen preview once ready.
                  </div>
                </div>
              )}

              {history.map((item) => {
                const isSelected = selected?.project.id === item.project.id;
                return (
                  <div
                    key={`${item.project.id}-${item.builtAt}`}
                    onClick={() => {
                      setSelected(item);
                      setActiveChecks(null);
                      setRightTab(item.project.runtime === 'static' ? 'preview' : 'checks');
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setSelected(item);
                        setActiveChecks(null);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-4 transition-colors space-y-2 ${
                      isSelected
                        ? 'border-[#3B82F6]/60 bg-[#141C2B]'
                        : 'border-[#1E2430] bg-[#12161F] hover:border-[#2B3345]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#E6EAF2] truncate">
                        {item.project.name}
                      </span>
                      <span
                        className={`shrink-0 text-[11px] font-medium ${
                          item.allPassed ? 'text-[#6EE7B7]' : 'text-[#F59E0B]'
                        }`}
                      >
                        {item.allPassed ? 'Verified' : 'Needs fix'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-[#98A2B3] line-clamp-3">
                      {item.summary}
                    </p>
                    {item.referenceNames && item.referenceNames.length > 0 && (
                      <div className="truncate font-mono text-[10px] text-[#60A5FA]" title={item.referenceNames.join(', ')}>
                        Refs: {item.referenceNames.join(', ')}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#7D8799]">
                      <span
                        className="truncate max-w-[230px]"
                        title={
                          item.attempts && item.attempts.length > 0
                            ? item.attempts.map((a) => `${a.modelId}: ${a.status}${a.error ? ` (${a.error})` : ''}`).join('\n')
                            : item.providerUsed
                        }
                      >
                        {item.modelUsed}
                        {item.mode === 'edit' ? ' · edited' : ''}
                      </span>
                      {item.fallbackUsed && (
                        <span
                          className="text-[#F59E0B] font-medium"
                          title={
                            item.attempts?.map((a) => `${a.modelId}: ${a.status}${a.error ? ` (${a.error})` : ''}`).join('\n') ||
                            'Switched to fallback model'
                          }
                        >
                          Switched
                        </span>
                      )}
                    </div>
                    {isSelected && item.attempts && item.attempts.length > 1 && (
                      <div className="rounded border border-[#1E2430] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-[10px] text-[#8A94A6] space-y-0.5">
                        {item.attempts.map((a, idx) => (
                          <div key={`${a.modelId}-${idx}`} className="flex items-center justify-between gap-2">
                            <span className="truncate">{a.modelId}</span>
                            <span className={a.status === 'ok' ? 'text-[#6EE7B7]' : 'text-[#FCA5A5]'}>
                              {a.status === 'ok' ? 'ok' : 'fallback'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 text-[11px] text-[#667085]">
                      <span className="font-mono tabular-nums">
                        {item.filesCreated.length} files · {item.checks.filter((c) => c.passed).length}/{item.checks.length} checks
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected(item);
                          setRightTab(item.project.runtime === 'static' ? 'preview' : 'checks');
                          setIsFullscreen(true);
                        }}
                        className="text-[#60A5FA] hover:underline"
                      >
                        Fullscreen
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Minimal Prompt Composer */}
        <div className="border-t border-[#1E2430] bg-[#0E1116] p-4 space-y-2.5">
          {error && (
            <div className="flex items-start gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1 rounded-md bg-[#0B0D11] p-0.5">
              <button
                type="button"
                onClick={() => setBuildMode('create')}
                className={`rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  buildMode === 'create'
                    ? 'bg-[#1D2432] text-[#E6EAF2]'
                    : 'text-[#667085] hover:text-[#CBD2DF]'
                }`}
              >
                New App
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selected) setBuildMode('edit');
                }}
                disabled={!selected}
                title={selected ? `Edit ${selected.project.name}` : 'Select a built app first'}
                className={`rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                  buildMode === 'edit'
                    ? 'bg-[#1D2432] text-[#E6EAF2]'
                    : 'text-[#667085] hover:text-[#CBD2DF]'
                }`}
              >
                Edit Selected
              </button>
            </div>
            {buildMode === 'edit' && selected && (
              <span className="truncate font-mono text-[10px] text-[#60A5FA]" title={selected.project.name}>
                {selected.project.name}
              </span>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => void handleDropFiles(e)}
            className={`rounded-xl border p-2.5 transition-colors space-y-2 ${
              isDragOver
                ? 'border-[#3B82F6] bg-[#162135]'
                : 'border-[#262D3B] bg-[#131720] focus-within:border-[#3B82F6]'
            }`}
          >
            <ReferencePicker
              attachments={attachments}
              onChange={setAttachments}
              onProjectImported={async (proj) => {
                await onProjectCreated(proj);
                onOpenInIDE(proj.id);
              }}
              compact
            />
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void handleGenerate();
                }
              }}
              rows={3}
              placeholder={
                buildMode === 'edit' && selected
                  ? `Describe changes to make to ${selected.project.name}...`
                  : 'Describe the app or drop files, ZIPs, or photos here...'
              }
              className="w-full resize-none bg-transparent text-sm text-[#E6EAF2] placeholder:text-[#667085] focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                {buildMode === 'create' ? (
                  <div className="flex items-center gap-0.5 rounded-md bg-[#0B0D11] p-0.5 text-[11px] shrink-0">
                    <button
                      type="button"
                      onClick={() => setTemplate('web-app')}
                      className={`rounded px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        template === 'web-app'
                          ? 'bg-[#1D2432] text-[#E6EAF2]'
                          : 'text-[#667085] hover:text-[#CBD2DF]'
                      }`}
                    >
                      Web
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplate('node-api')}
                      className={`rounded px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        template === 'node-api'
                          ? 'bg-[#1D2432] text-[#E6EAF2]'
                          : 'text-[#667085] hover:text-[#CBD2DF]'
                      }`}
                    >
                      API
                    </button>
                  </div>
                ) : (
                  <span className="font-mono text-[11px] text-[#8A94A6] shrink-0">
                    {selected?.project.runtime === 'static' ? 'Web' : 'API'}
                  </span>
                )}
                <select
                  value={modelOverride}
                  onChange={(e) => setModelOverride(e.target.value)}
                  aria-label="Free AI model selection"
                  className="min-w-0 max-w-[140px] truncate rounded-md border border-[#232A38] bg-[#0B0D11] px-2 py-1 text-[11px] text-[#CBD2DF] focus:border-[#3B82F6] focus:outline-none"
                >
                  <option value="">Auto (Free)</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={building || !prompt.trim()}
                className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-full bg-[#3B82F6] px-3 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-40 transition-colors whitespace-nowrap"
                title={buildMode === 'edit' ? 'Update app' : 'Build app'}
              >
                <ArrowUp className="h-3.5 w-3.5" />
                <span>
                  {building
                    ? buildMode === 'edit'
                      ? 'Updating...'
                      : 'Building...'
                    : buildMode === 'edit'
                      ? 'Update'
                      : 'Build'}
                </span>
              </button>
            </div>
          </div>
          <p className="text-center text-[11px] text-[#556072]">
            Ctrl/Cmd + Enter to {buildMode === 'edit' ? 'update' : 'build'} · Opens preview full screen automatically
          </p>
        </div>
      </aside>

      {/* Right Full-Height Live Preview / Checks Canvas */}
      <section className="hidden min-w-0 flex-1 flex-col bg-[#0B0D11] lg:flex">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#1E2430] bg-[#0E1116] px-3">
          <div className="flex items-center gap-1 rounded-md bg-[#0B0D11] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRightTab('preview')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                rightTab === 'preview' ? 'bg-[#1D2432] text-[#E6EAF2]' : 'text-[#8A94A6] hover:text-[#E6EAF2]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('checks')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                rightTab === 'checks' ? 'bg-[#1D2432] text-[#E6EAF2]' : 'text-[#8A94A6] hover:text-[#E6EAF2]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Checks</span>
              {displayedChecks.length > 0 && (
                <span className="font-mono text-[11px] text-[#98A2B3] tabular-nums">
                  {passedCount}/{displayedChecks.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onOpenInIDE(previewProject.id)}
              className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium text-[#8A94A6] hover:text-[#E6EAF2] transition-colors"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Code</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {previewProject.runtime === 'static' && rightTab === 'preview' && (
              <div className="flex items-center gap-0.5 rounded-md bg-[#0B0D11] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewport('desktop')}
                  className={`rounded p-1 transition-colors ${viewport === 'desktop' ? 'bg-[#1D2432] text-[#E6EAF2]' : 'text-[#667085] hover:text-[#CBD2DF]'}`}
                  title="Desktop viewport"
                >
                  <Monitor className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewport('tablet')}
                  className={`rounded p-1 transition-colors ${viewport === 'tablet' ? 'bg-[#1D2432] text-[#E6EAF2]' : 'text-[#667085] hover:text-[#CBD2DF]'}`}
                  title="Tablet viewport (768px)"
                >
                  <Tablet className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewport('mobile')}
                  className={`rounded p-1 transition-colors ${viewport === 'mobile' ? 'bg-[#1D2432] text-[#E6EAF2]' : 'text-[#667085] hover:text-[#CBD2DF]'}`}
                  title="Mobile viewport (390px)"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <span className="hidden font-mono text-[11px] text-[#667085] xl:inline">{previewProject.name}</span>
            {previewProject.runtime === 'static' && (
              <button
                type="button"
                onClick={() => setPreviewKey((k) => k + 1)}
                className="rounded p-1.5 text-[#8A94A6] hover:bg-[#191F2B] hover:text-[#E6EAF2]"
                title="Reload preview"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            )}
            <a
              href={`/api/projects/${encodeURIComponent(previewProject.id)}/export`}
              download
              className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534] transition-colors whitespace-nowrap"
              title="Download project source as ZIP archive"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download .zip</span>
            </a>
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534] transition-colors whitespace-nowrap"
              title="Open app in full screen"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Fullscreen</span>
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          {rightTab === 'preview' ? renderPreviewSurface() : renderChecksPanel()}
        </div>
      </section>

      {/* Full-Screen App Preview Overlay (auto-opens after every app build!) */}
      {isFullscreen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#0B0D11]">
          <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[#1E2430] bg-[#0E1116] px-4">
            <div className="flex min-w-0 items-center gap-3 text-xs">
              <span className="font-mono font-semibold text-[#E6EAF2] truncate">
                {previewProject.name}
              </span>
              {displayedChecks.length > 0 && (
                <span
                  className={`whitespace-nowrap font-mono tabular-nums ${
                    passedCount === displayedChecks.length ? 'text-[#6EE7B7]' : 'text-[#F59E0B]'
                  }`}
                >
                  {passedCount}/{displayedChecks.length} checks passed
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {previewProject.runtime === 'static' && (
                <button
                  type="button"
                  onClick={() => setRightTab((t) => (t === 'checks' ? 'preview' : 'checks'))}
                  className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    rightTab === 'checks'
                      ? 'border-[#3B82F6] bg-[#3B82F6]/15 text-[#93C5FD]'
                      : 'border-[#262D3B] bg-[#141821] text-[#CBD2DF] hover:text-white'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{rightTab === 'checks' ? 'Show App' : 'Checks'}</span>
                </button>
              )}
              {previewProject.runtime === 'static' && rightTab === 'preview' && (
                <button
                  type="button"
                  onClick={() => setPreviewKey((k) => k + 1)}
                  className="rounded-md border border-[#262D3B] bg-[#141821] p-1.5 text-[#CBD2DF] hover:text-white"
                  title="Reload app preview"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
              <a
                href={`/api/projects/${encodeURIComponent(previewProject.id)}/export`}
                download
                className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs font-medium text-[#CBD2DF] hover:text-white whitespace-nowrap"
                title="Download project source as ZIP archive"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download .zip</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setIsFullscreen(false);
                  onOpenInIDE(previewProject.id);
                }}
                className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs font-medium text-[#CBD2DF] hover:text-white whitespace-nowrap"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Code</span>
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] whitespace-nowrap"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Exit Fullscreen</span>
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {rightTab === 'preview' ? renderPreviewSurface() : renderChecksPanel()}
          </div>
        </div>
      )}
    </div>
  );
}
