import { CheckCircle2, PackagePlus, RefreshCw, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ProjectDependencyReport, ProjectSummary, SystemRuntimeInfo } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface DependenciesViewProps {
  project: ProjectSummary;
  onApprovalCreated: () => void;
  onNavigateApprovals: () => void;
}

export function DependenciesView({ project, onApprovalCreated, onNavigateApprovals }: DependenciesViewProps) {
  const [runtimes, setRuntimes] = useState<SystemRuntimeInfo[]>([]);
  const [report, setReport] = useState<ProjectDependencyReport | null>(null);
  const [packageInput, setPackageInput] = useState('');
  const [isDev, setIsDev] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rt, dep] = await Promise.all([
        apiRequest<{ runtimes: SystemRuntimeInfo[] }>('/api/system/runtimes'),
        apiRequest<ProjectDependencyReport>(`/api/projects/${project.id}/dependencies`),
      ]);
      setRuntimes(rt.runtimes);
      setReport(dep);
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to inspect dependencies.' });
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const queueInstall = async (packages: string[], devFlag = false) => {
    setNotice(null);
    const label = packages.length ? packages.join(' ') : 'manifest dependencies';
    try {
      await apiRequest('/api/approvals', {
        method: 'POST',
        body: JSON.stringify({
          projectId: project.id,
          category: 'dependency_install',
          risk: 'medium',
          title: `npm install ${label}`,
          description: `Install ${label} into ${project.name} and verify node_modules after completion.`,
          commandPreview: `npm install${devFlag ? ' --save-dev' : ''}${packages.length ? ' ' + packages.join(' ') : ''}`,
          payload: { packages, isDev: devFlag },
        }),
      });
      onApprovalCreated();
      setPackageInput('');
      setNotice({ type: 'ok', text: `Install request queued for approval: npm install ${label}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to queue install.' });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">Dependencies & Runtimes</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Host runtime detection and verified project-level package management for {project.name}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Re-scan</span>
        </button>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-md border px-4 py-2.5 text-xs ${
            notice.type === 'ok'
              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
              : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
          }`}
        >
          <span>{notice.text}</span>
          {notice.type === 'ok' && (
            <button type="button" onClick={onNavigateApprovals} className="underline">
              Open Approvals
            </button>
          )}
        </div>
      )}

      {/* Host Runtimes */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">Host System Runtimes</h2>
        <div className="overflow-x-auto rounded-lg border border-[#1F2532] bg-[#0F1218]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F2532] text-[#98A2B3]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Runtime</th>
                <th className="px-4 py-2.5 font-medium">Binary</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Detected Version / Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2532]">
              {runtimes.map((rt) => (
                <tr key={rt.binary} className="hover:bg-[#141821]">
                  <td className="px-4 py-2.5 font-medium text-[#E6EAF2]">{rt.name}</td>
                  <td className="px-4 py-2.5 font-mono text-[#98A2B3]">{rt.binary}</td>
                  <td className="px-4 py-2.5">
                    {rt.installed ? (
                      <span className="flex items-center gap-1.5 text-[#6EE7B7]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Installed
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 text-[#98A2B3]">
                        <XCircle className="h-3.5 w-3.5 text-[#667085]" />
                        Not available
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#98A2B3]">
                    {rt.version || rt.error}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Project Dependencies */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EAF2]">
              Project Dependencies ({report?.manifestPath || 'No manifest'})
            </h2>
            {report && (
              <p className="text-xs text-[#667085] tabular-nums">
                {report.items.length} declared · {report.missingCount} missing from local install
              </p>
            )}
          </div>
          {report?.manager === 'npm' && report.missingCount > 0 && (
            <button
              type="button"
              onClick={() => void queueInstall([])}
              className="rounded-md bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
            >
              Queue Install Missing ({report.missingCount})
            </button>
          )}
        </div>

        {report?.manager === 'npm' && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#1F2532] bg-[#0F1218] p-3">
            <input
              type="text"
              value={packageInput}
              onChange={(e) => setPackageInput(e.target.value)}
              placeholder="Package names (e.g. zod, dayjs)"
              className="min-w-[220px] flex-1 rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs font-mono text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
            />
            <label className="flex items-center gap-1.5 text-xs text-[#98A2B3]">
              <input
                type="checkbox"
                checked={isDev}
                onChange={(e) => setIsDev(e.target.checked)}
                className="rounded border-[#262D3B] bg-[#0B0D11]"
              />
              <span>Dev dependency</span>
            </label>
            <button
              type="button"
              onClick={() => {
                const pkgs = packageInput.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
                if (pkgs.length > 0) void queueInstall(pkgs, isDev);
              }}
              className="flex items-center gap-1.5 rounded border border-[#2B4C86] bg-[#3B82F6]/15 px-3 py-1.5 text-xs font-medium text-[#93C5FD] hover:bg-[#3B82F6]/25"
            >
              <PackagePlus className="h-3.5 w-3.5" />
              <span>Request Install</span>
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-[#1F2532] bg-[#0F1218]">
          {loading ? (
            <div className="p-6 text-center text-xs text-[#667085]">Scanning workspace manifest...</div>
          ) : !report || report.items.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#667085]">
              No packages declared in {project.name} yet.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1F2532] text-[#98A2B3]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Package</th>
                  <th className="px-4 py-2.5 font-medium">Section</th>
                  <th className="px-4 py-2.5 font-medium">Declared</th>
                  <th className="px-4 py-2.5 font-medium">Installed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2532]">
                {report.items.map((item) => (
                  <tr key={`${item.section}-${item.name}`} className="hover:bg-[#141821]">
                    <td className="px-4 py-2.5 font-mono text-[#E6EAF2]">{item.name}</td>
                    <td className="px-4 py-2.5 text-[#98A2B3]">{item.section}</td>
                    <td className="px-4 py-2.5 font-mono text-[#98A2B3]">{item.versionSpec}</td>
                    <td className="px-4 py-2.5">
                      {item.installed ? (
                        <span className="font-mono text-[#6EE7B7]">{item.installedVersion}</span>
                      ) : (
                        <span className="text-[#F59E0B]">Missing</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
