import { Copy, Laptop, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { CompanionPairingState } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

export function CompanionView() {
  const [state, setState] = useState<CompanionPairingState | null>(null);
  const [files, setFiles] = useState<Array<{ path: string; content: string }>>([]);
  const [activeFile, setActiveFile] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await apiRequest<{
      state: CompanionPairingState;
      packageFiles: Array<{ path: string; content: string }>;
    }>('/api/companion/state');
    setState(res.state);
    setFiles(res.packageFiles);
    if (!activeFile && res.packageFiles.length > 0) setActiveFile(res.packageFiles[0].path);
  }, [activeFile]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRotate = async () => {
    const res = await apiRequest<{ state: CompanionPairingState }>('/api/companion/rotate-code', { method: 'POST' });
    setState(res.state);
  };

  const handleCopyCommand = async () => {
    if (!state) return;
    const cmd = `$env:DEVOS_URL="${window.location.origin}"; $env:DEVOS_PAIRING_CODE="${state.pairingCode}"; $env:DEVOS_ALLOWED_DIRS="C:\\Projects"; npm start`;
    await navigator.clipboard.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const selected = files.find((f) => f.path === activeFile);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">Windows Local Companion</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Separate authenticated local agent for restricted Windows directory access, winget checks, and local Ollama bridging.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRotate()}
          className="flex items-center gap-1.5 rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#E6EAF2] hover:bg-[#1E2534]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Rotate Pairing Code</span>
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-semibold text-[#E6EAF2]">
              <Laptop className="h-4 w-4 text-[#3B82F6]" />
              <span>Connection Status</span>
            </span>
            <span className={`text-xs font-medium ${state?.paired ? 'text-[#6EE7B7]' : 'text-[#F59E0B]'}`}>
              {state?.paired ? 'Connected' : 'Waiting for companion'}
            </span>
          </div>
          <div className="rounded border border-[#1F2532] bg-[#0B0D11] px-4 py-3">
            <div className="text-[11px] text-[#667085]">Active Pairing Code</div>
            <div className="mt-1 font-mono text-lg font-semibold tracking-wider text-[#E6EAF2]">
              {state?.pairingCode || '—'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyCommand()}
            className="flex items-center gap-1.5 rounded border border-[#2B4C86] bg-[#3B82F6]/15 px-3 py-1.5 text-xs font-medium text-[#93C5FD] hover:bg-[#3B82F6]/25"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{copied ? 'Copied PowerShell command' : 'Copy Windows Launch Command'}</span>
          </button>
        </div>

        <div className="rounded-lg border border-[#1F2532] bg-[#0F1218] p-5 space-y-2">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Security Boundaries</h2>
          <ul className="list-disc space-y-1.5 pl-4 text-xs text-[#98A2B3]">
            <li>Explicit directory allowlisting via DEVOS_ALLOWED_DIRS prevents unauthorized filesystem access.</li>
            <li>System-level installs (winget), protected writes, and deletions always require user approval.</li>
            <li>Local Ollama endpoints run over localhost on your PC and stay isolated from cloud SSRF boundaries.</li>
            <li>Short-lived pairing codes rotate cleanly without persisting host secrets in browser storage.</li>
          </ul>
        </div>
      </div>

      {/* Bundled Companion Source Inspector */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">Companion Package Source (packages/windows-companion)</h2>
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-1 rounded-lg border border-[#1F2532] bg-[#0F1218] p-2">
            {files.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setActiveFile(f.path)}
                className={`block w-full rounded px-3 py-2 text-left font-mono text-xs transition-colors ${
                  activeFile === f.path ? 'bg-[#1A2232] text-[#E6EAF2]' : 'text-[#98A2B3] hover:bg-[#141821]'
                }`}
              >
                {f.path}
              </button>
            ))}
          </div>
          <pre className="lg:col-span-2 max-h-96 overflow-auto rounded-lg border border-[#1F2532] bg-[#0F1218] p-4 font-mono text-xs leading-relaxed text-[#CBD2DF]">
            {selected?.content || 'Select a file to inspect.'}
          </pre>
        </div>
      </section>
    </div>
  );
}
