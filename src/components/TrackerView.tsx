import { CheckCircle2, Clock, FlaskConical, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ImplementationReport } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

export function TrackerView() {
  const [report, setReport] = useState<ImplementationReport | null>(null);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    const res = await apiRequest<ImplementationReport>('/api/tracker');
    setReport(res);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunTests = async () => {
    setTesting(true);
    try {
      const res = await apiRequest<{ report: ImplementationReport }>('/api/tracker/run-tests', { method: 'POST' });
      setReport(res.report);
    } finally {
      setTesting(false);
    }
  };

  if (!report) {
    return <div className="p-6 text-xs text-[#667085]">Loading implementation tracker...</div>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">Implementation Tracker</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Verified status across all 9 DevOS phases, environment constraints, credentials, and automated checks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRunTests()}
          disabled={testing}
          className="flex items-center gap-1.5 rounded bg-[#3B82F6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
        >
          <FlaskConical className="h-3.5 w-3.5" />
          <span>{testing ? 'Running Checks...' : 'Run Self-Tests'}</span>
        </button>
      </div>

      {/* Environment & Credentials */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Host Environment & Limitations</h2>
          <p className="font-mono text-xs text-[#98A2B3]">
            {report.environment.platform} · Node {report.environment.nodeVersion}
          </p>
          <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-[#98A2B3]">
            {report.limitations.map((lim, i) => (
              <li key={i}>{lim}</li>
            ))}
          </ul>
        </section>

        <section className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-5 space-y-2.5">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Credentials Checklist</h2>
          <div className="divide-y divide-[#1F2532]">
            {report.requiredCredentials.map((cred) => (
              <div key={cred.name} className="flex items-center justify-between gap-2 py-2 text-xs">
                <div className="min-w-0">
                  <div className="font-mono text-[#E6EAF2]">{cred.name}</div>
                  <div className="truncate text-[11px] text-[#667085]">{cred.purpose}</div>
                </div>
                <span className={`shrink-0 ${cred.configured ? 'text-[#6EE7B7]' : 'text-[#F59E0B]'}`}>
                  {cred.configured ? 'Configured' : 'Not set'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Automated Self-Test Results */}
      {report.lastTestResults.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Latest Verification Results</h2>
          <div className="divide-y divide-[#1F2532] rounded-lg border border-[#1F2532] bg-[#0F1218]">
            {report.lastTestResults.map((t, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  {t.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-[#EF4444]" />
                  )}
                  <span className="font-medium text-[#E6EAF2]">{t.name}</span>
                </div>
                <span className="font-mono text-[11px] text-[#98A2B3]">{t.detail}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 9-Phase Tracker */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">9-Phase Architecture Roadmap</h2>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {report.phases.map((p) => (
            <div key={p.phase} className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#E6EAF2]">
                  {p.phase}. {p.title}
                </span>
                <span
                  className={
                    p.status === 'completed'
                      ? 'text-[#6EE7B7]'
                      : p.status === 'partial'
                        ? 'text-[#F59E0B]'
                        : 'text-[#98A2B3]'
                  }
                >
                  {p.status}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#98A2B3]">{p.summary}</p>
              <div className="space-y-1 border-t border-[#1F2532] pt-2">
                {p.items.map((item) => (
                  <div key={item.id} className="flex items-start gap-2 text-[11px]">
                    {item.status === 'completed' ? (
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#10B981]" />
                    ) : (
                      <Clock className="mt-0.5 h-3 w-3 shrink-0 text-[#F59E0B]" />
                    )}
                    <span className="text-[#CBD2DF]">{item.title}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
