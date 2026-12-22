import { AlertTriangle, CheckCircle2, FileDiff, Play, ShieldAlert, Terminal } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AgentRole, AgentTaskRun, ProjectSummary } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface AgentsViewProps {
  project: ProjectSummary;
  onApprovalCreated: () => void;
  onNavigateView: (view: 'approvals' | 'ide') => void;
}

const AGENTS: Array<{ role: AgentRole; label: string; focus: string }> = [
  { role: 'architect', label: 'Architect Agent', focus: 'Analyze workspace structure and generate implementation plans.' },
  { role: 'coder', label: 'Coder Agent', focus: 'Propose complete file creations and edits tailored to this project.' },
  { role: 'debugger', label: 'Debugger Agent', focus: 'Diagnose runtime errors and propose targeted fixes.' },
  { role: 'dependency', label: 'Dependency Agent', focus: 'Audit manifests and propose safe npm install commands.' },
  { role: 'devops', label: 'DevOps Agent', focus: 'Prepare Dockerfile, healthchecks, and deployment configs.' },
];

export function AgentsView({ project, onApprovalCreated, onNavigateView }: AgentsViewProps) {
  const [role, setRole] = useState<AgentRole>('architect');
  const [prompt, setPrompt] = useState('Review the current project architecture and propose concrete improvements for reliability and testability.');
  const [runs, setRuns] = useState<AgentTaskRun[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRuns = useCallback(async () => {
    try {
      const res = await apiRequest<{ runs: AgentTaskRun[] }>(
        `/api/agents/runs?projectId=${encodeURIComponent(project.id)}`,
      );
      setRuns(res.runs);
    } catch {
      // ignore
    }
  }, [project.id]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const handleDispatch = async () => {
    if (!prompt.trim()) return;
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ run: AgentTaskRun }>('/api/agents/run', {
        method: 'POST',
        body: JSON.stringify({
          projectId: project.id,
          agentRole: role,
          prompt: prompt.trim(),
        }),
      });
      await loadRuns();
      if (res.run.status === 'failed') {
        setError(res.run.error || 'Agent execution failed.');
      } else {
        setNotice(`${role} agent completed using ${res.run.modelUsed}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch agent.');
    } finally {
      setRunning(false);
    }
  };

  const handleApplyFile = async (run: AgentTaskRun, filePath: string, requiresApproval: boolean, content: string, action: string) => {
    setError(null);
    if (requiresApproval) {
      try {
        await apiRequest('/api/approvals', {
          method: 'POST',
          body: JSON.stringify({
            projectId: project.id,
            category: action === 'delete' ? 'file_delete' : 'protected_file_write',
            risk: 'high',
            title: `Agent ${action}: ${filePath}`,
            description: `Proposed by ${run.agentRole} agent on ${project.name}.`,
            filePath,
            payload: { filePath, content },
          }),
        });
        onApprovalCreated();
        setNotice(`Protected change to "${filePath}" queued in Approvals.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to queue approval.');
      }
      return;
    }

    try {
      await apiRequest(`/api/agents/runs/${run.id}/apply`, {
        method: 'POST',
        body: JSON.stringify({ filePath }),
      });
      await loadRuns();
      setNotice(`Applied ${filePath} directly to ${project.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply change.');
    }
  };

  const handleQueueCommand = async (run: AgentTaskRun, cmd: { command: string; args: string[]; reason: string; risk: 'low' | 'medium' | 'high' }) => {
    try {
      await apiRequest('/api/approvals', {
        method: 'POST',
        body: JSON.stringify({
          projectId: project.id,
          category: cmd.command === 'npm' && cmd.args[0] === 'install' ? 'dependency_install' : 'command_execution',
          risk: cmd.risk,
          title: `${cmd.command} ${cmd.args.join(' ')}`,
          description: `${cmd.reason} (Proposed by ${run.agentRole} agent)`,
          commandPreview: `${cmd.command} ${cmd.args.join(' ')}`,
          payload:
            cmd.command === 'npm' && cmd.args[0] === 'install'
              ? { packages: cmd.args.slice(1).filter((a) => !a.startsWith('-')), isDev: cmd.args.includes('-D') || cmd.args.includes('--save-dev') }
              : { command: cmd.command, args: cmd.args },
        }),
      });
      onApprovalCreated();
      setNotice(`Command "${cmd.command} ${cmd.args.join(' ')}" queued for approval.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue command.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">AI Agent Orchestration</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Specialized agents routed strictly through the Unified AI Gateway for project {project.name}.
          </p>
        </div>
        <div className="text-xs text-[#667085] tabular-nums">
          {runs.length} recorded run(s)
        </div>
      </div>

      {/* Dispatch Panel */}
      <div className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          {AGENTS.map((a) => (
            <button
              key={a.role}
              type="button"
              onClick={() => setRole(a.role)}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                role === a.role
                  ? 'border-[#3B82F6] bg-[#3B82F6]/15 text-[#93C5FD]'
                  : 'border-[#262D3B] bg-[#141821] text-[#98A2B3] hover:text-[#E6EAF2]'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-[#98A2B3]">{AGENTS.find((a) => a.role === role)?.focus}</p>

        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          placeholder="Describe the engineering task for this agent..."
          className="w-full rounded-md border border-[#262D3B] bg-[#0B0D11] p-3 text-sm text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#667085]">
            Protected files and shell commands always require explicit approval before executing.
          </span>
          <button
            type="button"
            onClick={() => void handleDispatch()}
            disabled={running}
            className="flex items-center gap-2 rounded-md bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50 transition-colors"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{running ? 'Running Agent...' : `Run ${AGENTS.find((a) => a.role === role)?.label}`}</span>
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-center justify-between rounded-md border border-[#10B981]/40 bg-[#10B981]/10 p-3 text-xs text-[#6EE7B7]">
            <span>{notice}</span>
            <div className="flex gap-3">
              {notice.includes('Approvals') && (
                <button type="button" onClick={() => onNavigateView('approvals')} className="underline">
                  View Approvals
                </button>
              )}
              {notice.includes('Applied') && (
                <button type="button" onClick={() => onNavigateView('ide')} className="underline">
                  Open in IDE
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Run History */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">Recent Agent Runs</h2>
        {runs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#262D3B] bg-[#0F1218] p-8 text-center text-xs text-[#667085]">
            No agent runs yet for {project.name}. Select a specialized agent above and assign a task.
          </div>
        ) : (
          runs.map((run) => (
            <div key={run.id} className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2532] pb-3">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold capitalize text-[#E6EAF2]">{run.agentRole} Agent</span>
                  <span className="text-[#667085]">·</span>
                  <span className={run.status === 'completed' ? 'text-[#6EE7B7]' : run.status === 'failed' ? 'text-[#FCA5A5]' : 'text-[#93C5FD]'}>
                    {run.status}
                  </span>
                  {run.modelUsed && (
                    <>
                      <span className="text-[#667085]">·</span>
                      <span className="font-mono text-[#98A2B3]">{run.modelUsed}</span>
                    </>
                  )}
                  {typeof run.latencyMs === 'number' && (
                    <>
                      <span className="text-[#667085]">·</span>
                      <span className="font-mono text-[#667085] tabular-nums">{run.latencyMs}ms</span>
                    </>
                  )}
                </div>
                <span className="font-mono text-[11px] text-[#667085] tabular-nums">
                  {new Date(run.createdAt).toLocaleString()}
                </span>
              </div>

              <p className="text-xs text-[#98A2B3]">Task: {run.prompt}</p>
              {run.error && (
                <div className="rounded border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
                  {run.error}
                </div>
              )}
              {run.summary && <p className="text-sm leading-relaxed text-[#E6EAF2]">{run.summary}</p>}

              {run.planSteps.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-[#CBD2DF]">Plan Steps</h3>
                  <ol className="list-decimal space-y-1 pl-4 text-xs text-[#98A2B3]">
                    {run.planSteps.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ol>
                </div>
              )}

              {run.proposedChanges.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#CBD2DF]">Proposed File Changes</h3>
                  {run.proposedChanges.map((ch) => (
                    <div key={ch.path} className="rounded-md border border-[#1F2532] bg-[#0B0D11] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <FileDiff className="h-3.5 w-3.5 text-[#3B82F6]" />
                          <span className="font-mono text-[#E6EAF2]">{ch.path}</span>
                          <span className="text-[#667085]">·</span>
                          <span className="text-[#98A2B3]">{ch.action}</span>
                          {ch.requiresApproval && (
                            <span className="flex items-center gap-1 text-[#F59E0B]">
                              <ShieldAlert className="h-3 w-3" />
                              Approval required
                            </span>
                          )}
                        </div>
                        {ch.applied ? (
                          <span className="flex items-center gap-1 text-xs text-[#6EE7B7]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Applied
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleApplyFile(run, ch.path, ch.requiresApproval, ch.content, ch.action)}
                            className="rounded border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534]"
                          >
                            {ch.requiresApproval ? 'Queue Approval' : 'Apply to Workspace'}
                          </button>
                        )}
                      </div>
                      {ch.reason && <p className="mt-1.5 text-xs text-[#98A2B3]">{ch.reason}</p>}
                    </div>
                  ))}
                </div>
              )}

              {run.proposedCommands.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#CBD2DF]">Proposed Commands</h3>
                  {run.proposedCommands.map((cmd, idx) => (
                    <div
                      key={`${cmd.command}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#1F2532] bg-[#0B0D11] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-mono text-xs text-[#E6EAF2]">
                          <Terminal className="h-3.5 w-3.5 text-[#3B82F6]" />
                          <span>
                            {cmd.command} {cmd.args.join(' ')}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#98A2B3]">
                          {cmd.reason} · Risk: {cmd.risk}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleQueueCommand(run, cmd)}
                        className="rounded border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534] whitespace-nowrap"
                      >
                        Queue Approval
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
