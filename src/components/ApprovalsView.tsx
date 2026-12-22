import { CheckCircle2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ApprovalRequest, AuditEntry } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface ApprovalsViewProps {
  onApprovalsUpdated: () => void;
}

export function ApprovalsView({ onApprovalsUpdated }: ApprovalsViewProps) {
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [aprRes, audRes] = await Promise.all([
        apiRequest<{ approvals: ApprovalRequest[] }>('/api/approvals'),
        apiRequest<{ entries: AuditEntry[] }>('/api/audit'),
      ]);
      setApprovals(aprRes.approvals);
      setAudit(audRes.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approvals.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleResolve = async (id: string, decision: 'approve' | 'reject') => {
    setBusyId(id);
    setError(null);
    try {
      await apiRequest(`/api/approvals/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await loadData();
      onApprovalsUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve request.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">Approvals & Audit Trail</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Explicit human approval required for dependency installs, runtime commands, protected file edits, deletions, and deployments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="flex items-center gap-1.5 rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#E6EAF2] hover:bg-[#1E2534]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">
          Approval Queue ({approvals.filter((a) => a.status === 'pending').length} pending)
        </h2>
        {approvals.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#262D3B] bg-[#0F1218] p-8 text-center text-xs text-[#667085]">
            No approval requests recorded yet. Trigger a package install, run command, or protected file save to inspect it here.
          </div>
        ) : (
          <div className="space-y-3">
            {approvals.map((a) => (
              <div key={a.id} className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#E6EAF2]">
                      <ShieldAlert
                        className={`h-4 w-4 ${
                          a.risk === 'high' ? 'text-[#EF4444]' : a.risk === 'medium' ? 'text-[#F59E0B]' : 'text-[#3B82F6]'
                        }`}
                      />
                      <span>{a.title}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#98A2B3]">{a.description}</p>
                    <p className="mt-1 text-[11px] text-[#667085]">
                      Category: {a.category} · Risk: {a.risk} · Status: {a.status}
                    </p>
                  </div>

                  {a.status === 'pending' ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() => void handleResolve(a.id, 'reject')}
                        className="flex items-center gap-1 rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#CBD2DF] hover:border-[#EF4444]/40 hover:text-[#FCA5A5] disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() => void handleResolve(a.id, 'approve')}
                        className="flex items-center gap-1 rounded bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{busyId === a.id ? 'Executing...' : 'Approve & Execute'}</span>
                      </button>
                    </div>
                  ) : (
                    <span
                      className={`text-xs font-medium ${
                        a.status === 'executed'
                          ? 'text-[#6EE7B7]'
                          : a.status === 'failed'
                            ? 'text-[#FCA5A5]'
                            : 'text-[#98A2B3]'
                      }`}
                    >
                      {a.status}
                    </span>
                  )}
                </div>

                {a.commandPreview && (
                  <pre className="rounded border border-[#1F2532] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#93C5FD]">
                    {a.commandPreview}
                  </pre>
                )}

                {a.executionOutput && (
                  <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded border border-[#1F2532] bg-[#0B0D11] p-3 font-mono text-[11px] text-[#CBD2DF]">
                    {a.executionOutput}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">Recent Audit Log</h2>
        <div className="overflow-x-auto rounded-lg border border-[#1F2532] bg-[#0F1218]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F2532] text-[#98A2B3]">
              <tr>
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-4 py-2 font-medium">Action</th>
                <th className="px-4 py-2 font-medium">Actor</th>
                <th className="px-4 py-2 font-medium">Target</th>
                <th className="px-4 py-2 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2532]">
              {audit.slice(0, 20).map((entry) => (
                <tr key={entry.id} className="hover:bg-[#141821]">
                  <td className="px-4 py-2 font-mono text-[11px] text-[#667085] tabular-nums whitespace-nowrap">
                    {new Date(entry.ts).toLocaleTimeString()}
                  </td>
                  <td className="px-4 py-2 font-mono text-[#E6EAF2]">{entry.action}</td>
                  <td className="px-4 py-2 text-[#98A2B3]">{entry.actor}</td>
                  <td className="px-4 py-2 text-[#CBD2DF]">{entry.target}</td>
                  <td
                    className={`px-4 py-2 font-medium ${
                      entry.outcome === 'success'
                        ? 'text-[#6EE7B7]'
                        : entry.outcome === 'failed'
                          ? 'text-[#FCA5A5]'
                          : 'text-[#F59E0B]'
                    }`}
                  >
                    {entry.outcome}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
