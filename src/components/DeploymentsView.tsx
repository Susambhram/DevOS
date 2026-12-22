import { CheckCircle2, CloudUpload, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { DeploymentAdapterStatus, DeploymentProviderId, DeploymentRecord, ProjectSummary } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface DeploymentsViewProps {
  project: ProjectSummary;
}

export function DeploymentsView({ project }: DeploymentsViewProps) {
  const [adapters, setAdapters] = useState<DeploymentAdapterStatus[]>([]);
  const [deployments, setDeployments] = useState<DeploymentRecord[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [adRes, depRes] = await Promise.all([
      apiRequest<{ adapters: DeploymentAdapterStatus[] }>('/api/deployments/adapters'),
      apiRequest<{ deployments: DeploymentRecord[] }>(`/api/deployments?projectId=${encodeURIComponent(project.id)}`),
    ]);
    setAdapters(adRes.adapters);
    setDeployments(depRes.deployments);
  }, [project.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handlePreflight = async (providerId: DeploymentProviderId) => {
    setBusyId(providerId);
    try {
      await apiRequest('/api/deployments/preflight', {
        method: 'POST',
        body: JSON.stringify({ projectId: project.id, providerId }),
      });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="border-b border-[#1F2532] pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">Deployment Adapters</h1>
        <p className="mt-1 text-xs text-[#98A2B3]">
          Independent provider adapters for {project.name}. DevOS runs real pre-flight verification and never fabricates live URLs without provider credentials.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {adapters.map((a) => (
          <div key={a.id} className="flex flex-col justify-between rounded-lg border border-[#1F2532] bg-[#0F1218] p-5 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#E6EAF2]">{a.name}</h2>
                <span className={`text-xs font-medium ${a.configured ? 'text-[#6EE7B7]' : 'text-[#F59E0B]'}`}>
                  {a.configured ? 'Configured' : `Needs ${a.envVarName}`}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#98A2B3]">{a.description}</p>
              <div className="text-[11px] text-[#667085]">
                Runtimes: {a.supportedRuntimes.join(', ')} · Required: {a.requiredFiles.join(', ')}
              </div>
              <ul className="list-disc space-y-1 pl-4 text-xs text-[#98A2B3]">
                {a.limitations.map((lim, i) => (
                  <li key={i}>{lim}</li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-between border-t border-[#1F2532] pt-3">
              <span className="truncate text-[11px] text-[#667085]">{a.lastCheckMessage}</span>
              <button
                type="button"
                onClick={() => void handlePreflight(a.id)}
                disabled={busyId === a.id}
                className="ml-3 flex items-center gap-1.5 rounded border border-[#2B4C86] bg-[#3B82F6]/15 px-3 py-1.5 text-xs font-medium text-[#93C5FD] hover:bg-[#3B82F6]/25 whitespace-nowrap shrink-0"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>{busyId === a.id ? 'Checking...' : 'Run Pre-flight'}</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">Pre-flight History</h2>
        {deployments.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#262D3B] bg-[#0F1218] p-6 text-center text-xs text-[#667085]">
            No deployment checks executed yet for {project.name}.
          </div>
        ) : (
          <div className="space-y-3">
            {deployments.map((d) => (
              <div key={d.id} className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold uppercase text-[#E6EAF2]">{d.providerId}</span>
                  <span
                    className={
                      d.status === 'preflight_passed' || d.status === 'deployed'
                        ? 'text-[#6EE7B7]'
                        : d.status === 'blocked_credentials'
                          ? 'text-[#F59E0B]'
                          : 'text-[#FCA5A5]'
                    }
                  >
                    {d.status}
                  </span>
                </div>
                <p className="text-xs text-[#98A2B3]">{d.message}</p>
                <div className="space-y-1">
                  {d.checks.map((c, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-xs">
                      {c.passed ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                      ) : (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                      )}
                      <div>
                        <span className="text-[#E6EAF2]">{c.name}: </span>
                        <span className="text-[#98A2B3]">{c.detail}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
