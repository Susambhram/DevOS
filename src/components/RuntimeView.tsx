import { Play, RefreshCw, Square, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ProjectSummary, RuntimeProcessInfo } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface RuntimeViewProps {
  project: ProjectSummary;
  onApprovalCreated: () => void;
  onNavigateApprovals: () => void;
}

export function RuntimeView({ project, onApprovalCreated, onNavigateApprovals }: RuntimeViewProps) {
  const [processes, setProcesses] = useState<RuntimeProcessInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [command, setCommand] = useState('node');
  const [argsText, setArgsText] = useState(
    project.id === 'proj_task_api' ? 'test/tasks.test.js' : project.entryPoint,
  );
  const [notice, setNotice] = useState<string | null>(null);

  const loadProcesses = useCallback(async () => {
    try {
      const res = await apiRequest<{ processes: RuntimeProcessInfo[] }>(
        `/api/runtime/processes?projectId=${encodeURIComponent(project.id)}`,
      );
      setProcesses(res.processes);
      if (!selectedId && res.processes.length > 0) setSelectedId(res.processes[0].id);
    } catch {
      // ignore
    }
  }, [project.id, selectedId]);

  useEffect(() => {
    void loadProcesses();
    const id = setInterval(() => void loadProcesses(), 3000);
    return () => clearInterval(id);
  }, [loadProcesses]);

  const handleQueueCommand = async () => {
    const args = argsText.trim().split(/\s+/).filter(Boolean);
    await apiRequest('/api/approvals', {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        category: 'command_execution',
        risk: 'medium',
        title: `Run ${command} ${args.join(' ')}`,
        description: `Execute allowlisted runtime command inside ${project.name}.`,
        commandPreview: `${command} ${args.join(' ')}`,
        payload: { command, args },
      }),
    });
    onApprovalCreated();
    setNotice(`Queued "${command} ${args.join(' ')}" in Approvals.`);
  };

  const handleStop = async (procId: string) => {
    await apiRequest(`/api/runtime/processes/${procId}/stop`, { method: 'POST' });
    await loadProcesses();
  };

  const handleClearStopped = async () => {
    await apiRequest('/api/runtime/clear-stopped', { method: 'POST' });
    setSelectedId(null);
    await loadProcesses();
  };

  const active = processes.find((p) => p.id === selectedId) ?? processes[0];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">Runtime & Logs</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Sandboxed process execution tracking real PIDs, stdout/stderr logs, exit codes, and detected ports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleClearStopped()}
            className="flex items-center gap-1.5 rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#CBD2DF] hover:bg-[#1E2534]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Stopped</span>
          </button>
          <button
            type="button"
            onClick={() => void loadProcesses()}
            className="flex items-center gap-1.5 rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#E6EAF2] hover:bg-[#1E2534]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Command Launcher */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#1F2532] bg-[#0F1218] p-4">
        <select
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          className="rounded border border-[#262D3B] bg-[#0B0D11] px-2.5 py-1.5 text-xs font-mono text-[#E6EAF2]"
        >
          <option value="node">node</option>
          <option value="npm">npm</option>
          <option value="npx">npx</option>
          <option value="python3">python3</option>
          <option value="git">git</option>
        </select>
        <input
          type="text"
          value={argsText}
          onChange={(e) => setArgsText(e.target.value)}
          placeholder="Arguments (e.g. test/tasks.test.js)"
          className="min-w-[220px] flex-1 rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs font-mono text-[#E6EAF2]"
        />
        <button
          type="button"
          onClick={() => void handleQueueCommand()}
          className="flex items-center gap-1.5 rounded bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
        >
          <Play className="h-3.5 w-3.5" />
          <span>Request Run</span>
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-md border border-[#10B981]/40 bg-[#10B981]/10 px-4 py-2.5 text-xs text-[#6EE7B7]">
          <span>{notice}</span>
          <button type="button" onClick={onNavigateApprovals} className="underline">
            Open Approvals to Execute
          </button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-2">
          <h2 className="text-xs font-semibold text-[#CBD2DF]">Processes ({processes.length})</h2>
          {processes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#262D3B] bg-[#0F1218] p-6 text-center text-xs text-[#667085]">
              No processes executed yet for {project.name}.
            </div>
          ) : (
            processes.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className={`block w-full rounded-lg border p-3 text-left transition-colors ${
                  active?.id === p.id
                    ? 'border-[#3B82F6] bg-[#141C2B]'
                    : 'border-[#1F2532] bg-[#0F1218] hover:bg-[#141821]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#E6EAF2]">
                  <span className="truncate font-mono">{p.label}</span>
                  <span
                    className={
                      p.status === 'running'
                        ? 'text-[#6EE7B7]'
                        : p.status === 'failed'
                          ? 'text-[#FCA5A5]'
                          : 'text-[#98A2B3]'
                    }
                  >
                    {p.status}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#667085] tabular-nums">
                  PID {p.pid ?? '—'} · exit {p.exitCode ?? '—'}
                  {p.detectedPort ? ` · port ${p.detectedPort}` : ''}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-2 flex flex-col rounded-lg border border-[#1F2532] bg-[#0F1218] min-h-[360px]">
          <div className="flex items-center justify-between border-b border-[#1F2532] px-4 py-2.5 text-xs">
            <span className="font-mono text-[#E6EAF2]">
              {active ? `${active.command} ${active.args.join(' ')}` : 'Process Logs'}
            </span>
            {active?.status === 'running' && (
              <button
                type="button"
                onClick={() => void handleStop(active.id)}
                className="flex items-center gap-1 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] text-[#FCA5A5] hover:bg-[#EF4444]/20"
              >
                <Square className="h-3 w-3" />
                <span>Stop</span>
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
            {active ? (
              active.logs.map((line, idx) => (
                <div
                  key={`${line.ts}-${idx}`}
                  className={
                    line.stream === 'stderr'
                      ? 'text-[#FCA5A5]'
                      : line.stream === 'system'
                        ? 'text-[#60A5FA]'
                        : 'text-[#CBD2DF]'
                  }
                >
                  <span className="mr-3 text-[#4E596C] tabular-nums">
                    {new Date(line.ts).toLocaleTimeString()}
                  </span>
                  <span>{line.text}</span>
                </div>
              ))
            ) : (
              <div className="text-[#667085]">Select or run a process to inspect real output.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
