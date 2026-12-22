import Editor from '@monaco-editor/react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  Play,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FileNode, ProjectSummary, RuntimeProcessInfo } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface WorkspaceIDEProps {
  project: ProjectSummary;
  onApprovalCreated: () => void;
  onNavigateView: (view: 'approvals' | 'runtime') => void;
}

export function WorkspaceIDE({ project, onApprovalCreated, onNavigateView }: WorkspaceIDEProps) {
  const [tree, setTree] = useState<FileNode[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['src', 'test']));
  const [activePath, setActivePath] = useState<string>(project.entryPoint);
  const [content, setContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [language, setLanguage] = useState<string>('plaintext');
  const [isProtected, setIsProtected] = useState<boolean>(false);
  const [loadingFile, setLoadingFile] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [sidebarMode, setSidebarMode] = useState<'files' | 'search'>('files');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<Array<{ path: string; line: number; preview: string }>>([]);

  const [rightPane, setRightPane] = useState<'none' | 'preview' | 'ai'>('none');
  const [previewKey, setPreviewKey] = useState(0);
  const [aiPrompt, setAiPrompt] = useState('Explain what this file does and suggest one concrete improvement.');
  const [aiOutput, setAiOutput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const [creatingFile, setCreatingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [processes, setProcesses] = useState<RuntimeProcessInfo[]>([]);

  const isDirty = content !== savedContent;

  const loadTree = useCallback(async () => {
    try {
      const res = await apiRequest<{ files: FileNode[] }>(`/api/projects/${project.id}/files`);
      setTree(res.files);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load files.' });
    }
  }, [project.id]);

  const loadFile = useCallback(
    async (relPath: string) => {
      setLoadingFile(true);
      setFeedback(null);
      try {
        const res = await apiRequest<{
          path: string;
          content: string;
          language: string;
          isProtected: boolean;
        }>(`/api/projects/${project.id}/file?path=${encodeURIComponent(relPath)}`);
        setActivePath(res.path);
        setContent(res.content);
        setSavedContent(res.content);
        setLanguage(res.language);
        setIsProtected(res.isProtected);
      } catch (err) {
        setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to open file.' });
      } finally {
        setLoadingFile(false);
      }
    },
    [project.id],
  );

  const loadProcesses = useCallback(async () => {
    try {
      const res = await apiRequest<{ processes: RuntimeProcessInfo[] }>(
        `/api/runtime/processes?projectId=${encodeURIComponent(project.id)}`,
      );
      setProcesses(res.processes);
    } catch {
      // silent
    }
  }, [project.id]);

  useEffect(() => {
    void loadTree();
    void loadFile(project.entryPoint);
    void loadProcesses();
    if (project.runtime === 'static') setRightPane('preview');
    else setRightPane('none');
  }, [project.id, project.entryPoint, project.runtime, loadTree, loadFile, loadProcesses]);

  const handleSave = async () => {
    if (!activePath) return;
    if (isProtected) {
      try {
        await apiRequest('/api/approvals', {
          method: 'POST',
          body: JSON.stringify({
            projectId: project.id,
            category: 'protected_file_write',
            risk: 'high',
            title: `Write protected file: ${activePath}`,
            description: `Save modified contents to protected file "${activePath}" inside ${project.name}.`,
            filePath: activePath,
            payload: { filePath: activePath, content },
          }),
        });
        onApprovalCreated();
        setFeedback({ type: 'ok', text: `Protected file change queued for approval (${activePath}).` });
      } catch (err) {
        setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to queue approval.' });
      }
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/projects/${project.id}/file`, {
        method: 'PUT',
        body: JSON.stringify({ path: activePath, content }),
      });
      setSavedContent(content);
      setPreviewKey((k) => k + 1);
      setFeedback({ type: 'ok', text: `Saved ${activePath}` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFile = async () => {
    const clean = newFilePath.trim();
    if (!clean) return;
    try {
      await apiRequest(`/api/projects/${project.id}/file`, {
        method: 'PUT',
        body: JSON.stringify({ path: clean, content: '' }),
      });
      setNewFilePath('');
      setCreatingFile(false);
      await loadTree();
      await loadFile(clean);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to create file.' });
    }
  };

  const handleDeleteFile = async () => {
    if (!activePath) return;
    try {
      await apiRequest('/api/approvals', {
        method: 'POST',
        body: JSON.stringify({
          projectId: project.id,
          category: 'file_delete',
          risk: 'high',
          title: `Delete file: ${activePath}`,
          description: `Permanently remove "${activePath}" from ${project.name}.`,
          filePath: activePath,
          payload: { filePath: activePath },
        }),
      });
      onApprovalCreated();
      setFeedback({ type: 'ok', text: `Deletion of "${activePath}" sent to Approvals queue.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to request delete.' });
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchMatches([]);
      return;
    }
    try {
      const res = await apiRequest<{ matches: Array<{ path: string; line: number; preview: string }> }>(
        `/api/projects/${project.id}/search?q=${encodeURIComponent(searchQuery)}`,
      );
      setSearchMatches(res.matches);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Search failed.' });
    }
  };

  const handleAskAI = async () => {
    if (!aiPrompt.trim()) return;
    setAiBusy(true);
    setAiOutput('');
    try {
      const res = await apiRequest<{ text: string; modelUsed: string; latencyMs: number }>('/api/gateway/complete', {
        method: 'POST',
        body: JSON.stringify({
          taskType: 'explanation',
          systemInstruction: 'You are a concise senior engineer embedded in the DevOS IDE.',
          prompt: `File: ${activePath}\n\n\`\`\`${language}\n${content.slice(0, 6000)}\n\`\`\`\n\nRequest: ${aiPrompt}`,
        }),
      });
      setAiOutput(`${res.text}\n\n— Model: ${res.modelUsed} (${res.latencyMs}ms)`);
    } catch (err) {
      setAiOutput(`Error: ${err instanceof Error ? err.message : 'AI Gateway request failed.'}`);
    } finally {
      setAiBusy(false);
    }
  };

  const handleQueueRun = async () => {
    const command = project.runtime === 'python' ? 'python3' : 'node';
    const args = project.id === 'proj_task_api' ? ['test/tasks.test.js'] : [project.entryPoint];
    try {
      await apiRequest('/api/approvals', {
        method: 'POST',
        body: JSON.stringify({
          projectId: project.id,
          category: 'command_execution',
          risk: 'medium',
          title: `Run ${command} ${args.join(' ')}`,
          description: `Execute project command inside sandboxed workspace "${project.name}".`,
          commandPreview: `${command} ${args.join(' ')}`,
          payload: { command, args },
        }),
      });
      onApprovalCreated();
      setFeedback({ type: 'ok', text: 'Run command queued for approval. Open Approvals to execute.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not queue run command.' });
    }
  };

  const toggleDir = (dirPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const renderNodes = (nodes: FileNode[], depth = 0) =>
    nodes.map((node) => {
      const isDir = node.type === 'directory';
      const isOpen = expanded.has(node.path);
      const isActive = node.path === activePath;
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => (isDir ? toggleDir(node.path) : void loadFile(node.path))}
            style={{ paddingLeft: `${10 + depth * 12}px` }}
            className={`flex w-full items-center gap-1.5 py-1.5 pr-2 text-left text-xs transition-colors ${
              isActive
                ? 'bg-[#1A2232] text-[#E6EAF2] font-medium'
                : 'text-[#98A2B3] hover:bg-[#141821] hover:text-[#E6EAF2]'
            }`}
          >
            {isDir ? (
              isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#667085]" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
            ) : (
              <span className="w-3.5 shrink-0" />
            )}
            {isDir ? (
              isOpen ? <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#3B82F6]" /> : <Folder className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
            ) : (
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
            )}
            <span className="truncate">{node.name}</span>
          </button>
          {isDir && isOpen && node.children && renderNodes(node.children, depth + 1)}
        </div>
      );
    });

  const latestProc = processes[0];

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* File Explorer Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-[#1F2532] bg-[#0F1218]">
        <div className="flex items-center justify-between border-b border-[#1F2532] px-3 py-2">
          <div className="flex items-center gap-1 rounded bg-[#0B0D11] p-0.5">
            <button
              type="button"
              onClick={() => setSidebarMode('files')}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                sidebarMode === 'files' ? 'bg-[#1A2232] text-[#E6EAF2]' : 'text-[#667085] hover:text-[#CBD2DF]'
              }`}
            >
              Files
            </button>
            <button
              type="button"
              onClick={() => setSidebarMode('search')}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                sidebarMode === 'search' ? 'bg-[#1A2232] text-[#E6EAF2]' : 'text-[#667085] hover:text-[#CBD2DF]'
              }`}
            >
              Search
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCreatingFile((v) => !v)}
              className="rounded p-1 text-[#98A2B3] hover:bg-[#191F2B] hover:text-[#E6EAF2]"
              title="New file"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void loadTree()}
              className="rounded p-1 text-[#98A2B3] hover:bg-[#191F2B] hover:text-[#E6EAF2]"
              title="Refresh files"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {sidebarMode === 'files' ? (
          <div className="flex-1 overflow-y-auto py-1">
            {creatingFile && (
              <div className="border-b border-[#1F2532] px-2.5 py-2">
                <input
                  type="text"
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreateFile();
                    if (e.key === 'Escape') setCreatingFile(false);
                  }}
                  placeholder="src/helper.js"
                  className="w-full rounded border border-[#262D3B] bg-[#0B0D11] px-2 py-1 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
                  autoFocus
                />
                <div className="mt-1.5 flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreatingFile(false)}
                    className="text-[11px] text-[#667085] hover:text-[#CBD2DF]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreateFile()}
                    className="rounded bg-[#3B82F6] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#2563EB]"
                  >
                    Create
                  </button>
                </div>
              </div>
            )}
            {renderNodes(tree)}
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden p-2.5">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
                placeholder="Search workspace..."
                className="min-w-0 flex-1 rounded border border-[#262D3B] bg-[#0B0D11] px-2 py-1.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSearch()}
                className="rounded border border-[#262D3B] bg-[#141821] px-2 text-[#CBD2DF] hover:bg-[#1E2534]"
                aria-label="Run search"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2 flex-1 space-y-1 overflow-y-auto">
              {searchMatches.length === 0 ? (
                <p className="px-1 py-4 text-center text-xs text-[#667085]">
                  {searchQuery ? 'No matches found.' : 'Enter text to search files.'}
                </p>
              ) : (
                searchMatches.map((m, idx) => (
                  <button
                    key={`${m.path}-${m.line}-${idx}`}
                    type="button"
                    onClick={() => void loadFile(m.path)}
                    className="block w-full rounded px-2 py-1.5 text-left hover:bg-[#141821]"
                  >
                    <div className="flex items-center justify-between text-[11px] font-medium text-[#E6EAF2]">
                      <span className="truncate">{m.path}</span>
                      <span className="font-mono text-[#667085] tabular-nums">:{m.line}</span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-[#98A2B3]">{m.preview}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </aside>

      {/* Main Editor Column */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0B0D11]">
        {/* Editor Toolbar */}
        <div className="flex items-center justify-between gap-3 border-b border-[#1F2532] bg-[#0F1218] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#3B82F6]" />
            <span className="truncate font-mono text-[#E6EAF2]">{activePath}</span>
            {isDirty && <span className="text-[11px] text-[#F59E0B]">Modified</span>}
            {isProtected && (
              <span className="flex items-center gap-1 text-[11px] text-[#F59E0B]">
                <ShieldAlert className="h-3 w-3" />
                Protected
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !isDirty}
              className="flex items-center gap-1.5 rounded border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534] disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{isProtected ? 'Request Save' : saving ? 'Saving...' : 'Save'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteFile()}
              className="flex items-center gap-1 rounded border border-[#262D3B] bg-[#141821] px-2 py-1 text-xs text-[#98A2B3] hover:border-[#EF4444]/40 hover:text-[#FCA5A5] transition-colors whitespace-nowrap"
              title="Request file deletion via Approvals"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleQueueRun()}
              className="flex items-center gap-1.5 rounded border border-[#2B4C86] bg-[#3B82F6]/15 px-2.5 py-1 text-xs font-medium text-[#93C5FD] hover:bg-[#3B82F6]/25 transition-colors whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Run</span>
            </button>
            <button
              type="button"
              onClick={() => setRightPane((p) => (p === 'ai' ? 'none' : 'ai'))}
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                rightPane === 'ai'
                  ? 'border-[#3B82F6] bg-[#3B82F6] text-white'
                  : 'border-[#262D3B] bg-[#141821] text-[#CBD2DF] hover:bg-[#1E2534]'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>AI Assist</span>
            </button>
            {project.runtime === 'static' && (
              <button
                type="button"
                onClick={() => setRightPane((p) => (p === 'preview' ? 'none' : 'preview'))}
                className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  rightPane === 'preview'
                    ? 'border-[#3B82F6] bg-[#3B82F6] text-white'
                    : 'border-[#262D3B] bg-[#141821] text-[#CBD2DF] hover:bg-[#1E2534]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Preview</span>
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between border-b px-3 py-1.5 text-xs ${
              feedback.type === 'ok'
                ? 'border-[#10B981]/30 bg-[#10B981]/10 text-[#6EE7B7]'
                : 'border-[#EF4444]/30 bg-[#EF4444]/10 text-[#FCA5A5]'
            }`}
          >
            <span>{feedback.text}</span>
            <div className="flex items-center gap-3">
              {feedback.text.includes('approval') && (
                <button
                  type="button"
                  onClick={() => onNavigateView('approvals')}
                  className="underline hover:text-white"
                >
                  Open Approvals
                </button>
              )}
              <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Monaco + Optional Side Pane */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="min-w-0 flex-1">
            {loadingFile ? (
              <div className="flex h-full items-center justify-center text-xs text-[#667085]">
                Loading {activePath}...
              </div>
            ) : (
              <Editor
                height="100%"
                language={language}
                theme="vs-dark"
                value={content}
                onChange={(val) => setContent(val ?? '')}
                options={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 13,
                  lineHeight: 20,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  padding: { top: 14, bottom: 14 },
                  automaticLayout: true,
                  tabSize: 2,
                }}
              />
            )}
          </div>

          {rightPane === 'preview' && (
            <div className="flex w-[42%] min-w-[320px] flex-col border-l border-[#1F2532] bg-[#0F1218]">
              <div className="flex items-center justify-between border-b border-[#1F2532] px-3 py-2 text-xs">
                <span className="font-medium text-[#E6EAF2]">Live Workspace Preview</span>
                <button
                  type="button"
                  onClick={() => setPreviewKey((k) => k + 1)}
                  className="flex items-center gap-1 text-[#98A2B3] hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Reload</span>
                </button>
              </div>
              <iframe
                key={`${project.id}-${previewKey}`}
                title="DevOS Workspace Preview"
                src={`/api/preview/${project.id}/index.html`}
                sandbox="allow-scripts allow-same-origin"
                className="flex-1 bg-[#0d1117]"
              />
            </div>
          )}

          {rightPane === 'ai' && (
            <div className="flex w-[36%] min-w-[300px] flex-col border-l border-[#1F2532] bg-[#0F1218]">
              <div className="border-b border-[#1F2532] px-3 py-2 text-xs font-medium text-[#E6EAF2]">
                Inline AI Assist (via Unified AI Gateway)
              </div>
              <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
                <textarea
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  rows={3}
                  className="w-full rounded border border-[#262D3B] bg-[#0B0D11] p-2.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
                  placeholder="Ask about the active file..."
                />
                <button
                  type="button"
                  onClick={() => void handleAskAI()}
                  disabled={aiBusy}
                  className="self-end rounded bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                >
                  {aiBusy ? 'Running via Gateway...' : 'Ask Gateway'}
                </button>
                {aiOutput && (
                  <pre className="whitespace-pre-wrap rounded border border-[#1F2532] bg-[#0B0D11] p-3 font-mono text-[11px] leading-relaxed text-[#CBD2DF]">
                    {aiOutput}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Compact Runtime Drawer */}
        <div className="flex h-28 shrink-0 flex-col border-t border-[#1F2532] bg-[#0F1218]">
          <div className="flex items-center justify-between border-b border-[#1F2532] px-3 py-1.5 text-[11px]">
            <div className="flex items-center gap-2 text-[#98A2B3]">
              <span className="font-medium text-[#E6EAF2]">Output</span>
              <span>·</span>
              <span className="tabular-nums">{processes.length} recorded process run(s)</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateView('runtime')}
              className="text-[#3B82F6] hover:underline"
            >
              Open Runtime Manager
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed text-[#98A2B3]">
            {latestProc && latestProc.logs.length > 0 ? (
              latestProc.logs.slice(-6).map((line, i) => (
                <div
                  key={`${line.ts}-${i}`}
                  className={line.stream === 'stderr' ? 'text-[#FCA5A5]' : line.stream === 'system' ? 'text-[#60A5FA]' : 'text-[#CBD2DF]'}
                >
                  {line.text}
                </div>
              ))
            ) : (
              <div className="text-[#667085]">
                No runtime output yet for {project.name}. Click Run to queue an approved execution command.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
