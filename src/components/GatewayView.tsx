import { AlertCircle, CheckCircle2, KeyRound, Plus, RefreshCw, Send } from 'lucide-react';
import { Fragment, useCallback, useEffect, useState } from 'react';
import type { ModelEntry, ProviderConfig, ProviderId, RoutingPolicy } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

export function GatewayView() {
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [policies, setPolicies] = useState<RoutingPolicy[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newProvName, setNewProvName] = useState('');
  const [newProvType, setNewProvType] = useState<ProviderId>('custom');
  const [newProvUrl, setNewProvUrl] = useState('');
  const [newProvKey, setNewProvKey] = useState('');

  const [testPrompt, setTestPrompt] = useState('Reply in one sentence confirming the DevOS AI Gateway connection.');
  const [testResult, setTestResult] = useState<string>('');
  const [testing, setTesting] = useState(false);

  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [editApiKey, setEditApiKey] = useState('');
  const [editBaseUrl, setEditBaseUrl] = useState('');
  const [savingProvider, setSavingProvider] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const res = await apiRequest<{
        providers: ProviderConfig[];
        models: ModelEntry[];
        routingPolicies: RoutingPolicy[];
      }>('/api/gateway/state');
      setProviders(res.providers);
      setModels(res.models);
      setPolicies(res.routingPolicies);
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load AI Gateway state.' });
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleToggleProvider = async (p: ProviderConfig) => {
    try {
      await apiRequest(`/api/gateway/providers/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !p.enabled }),
      });
      await loadState();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    }
  };

  const openProviderConfig = (p: ProviderConfig) => {
    if (editingProviderId === p.id) {
      setEditingProviderId(null);
      setEditApiKey('');
      setEditBaseUrl('');
      return;
    }
    setEditingProviderId(p.id);
    setEditApiKey('');
    setEditBaseUrl(p.baseUrl || '');
    setNotice(null);
  };

  const handleSaveProviderConfig = async (p: ProviderConfig) => {
    setSavingProvider(true);
    setNotice(null);
    try {
      const payload: { sessionApiKey?: string; baseUrl?: string; enabled?: boolean } = {};
      if (editApiKey.trim()) payload.sessionApiKey = editApiKey.trim();
      if (p.providerType === 'freellmapi' || p.providerType === 'custom' || editBaseUrl.trim() !== (p.baseUrl || '')) {
        payload.baseUrl = editBaseUrl.trim();
      }
      if (editApiKey.trim()) {
        payload.enabled = true;
      }
      await apiRequest(`/api/gateway/providers/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setEditingProviderId(null);
      setEditApiKey('');
      setEditBaseUrl('');
      setNotice({ type: 'ok', text: `Saved session configuration for ${p.name}. Keys stay encrypted in server memory only.` });
      await loadState();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save provider settings.' });
    } finally {
      setSavingProvider(false);
    }
  };

  const handleDiscover = async (p: ProviderConfig) => {
    setBusyId(p.id);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/gateway/providers/${p.id}/discover`, {
        method: 'POST',
      });
      setNotice({ type: 'ok', text: res.message });
      await loadState();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Discovery failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleModel = async (m: ModelEntry) => {
    try {
      await apiRequest(`/api/gateway/models/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !m.enabled }),
      });
      await loadState();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Model toggle failed.' });
    }
  };

  const handleUpdateRoute = async (policy: RoutingPolicy, primaryModelId: string) => {
    try {
      await apiRequest('/api/gateway/routing', {
        method: 'PUT',
        body: JSON.stringify({
          taskType: policy.taskType,
          primaryModelId,
          fallbackModelIds: policy.fallbackModelIds,
        }),
      });
      setNotice({ type: 'ok', text: `Updated routing policy for ${policy.label}.` });
      await loadState();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Routing update failed.' });
    }
  };

  const handleAddProvider = async () => {
    if (!newProvName.trim()) return;
    setNotice(null);
    try {
      await apiRequest('/api/gateway/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: newProvName.trim(),
          providerType: newProvType,
          baseUrl: newProvUrl.trim() || undefined,
          sessionApiKey: newProvKey.trim() || undefined,
        }),
      });
      setNewProvName('');
      setNewProvUrl('');
      setNewProvKey('');
      setNotice({ type: 'ok', text: 'Custom provider registered in Unified AI Gateway.' });
      await loadState();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to register provider.' });
    }
  };

  const handleRunTest = async () => {
    setTesting(true);
    setTestResult('');
    try {
      const res = await apiRequest<{
        text: string;
        modelUsed: string;
        providerUsed: string;
        fallbackUsed: boolean;
        latencyMs: number;
        attempts?: Array<{ modelId: string; providerType: string; status: 'ok' | 'error'; error?: string }>;
      }>('/api/gateway/complete', {
        method: 'POST',
        body: JSON.stringify({
          taskType: 'explanation',
          prompt: testPrompt,
        }),
      });
      const trace =
        res.attempts && res.attempts.length > 0
          ? `\nAttempts: ${res.attempts.map((a) => `${a.modelId} (${a.status})`).join(' -> ')}`
          : '';
      setTestResult(
        `${res.text}\n\nProvider: ${res.providerUsed} · Model: ${res.modelUsed} · Latency: ${res.latencyMs}ms${res.fallbackUsed ? ' (fallback switched)' : ''}${trace}`,
      );
    } catch (err) {
      setTestResult(`Gateway error: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">Unified AI Gateway</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Independent provider adapters, dynamic model discovery, activation controls, and fallback routing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadState()}
          className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs font-medium text-[#E6EAF2] hover:bg-[#1E2534]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-md border px-4 py-2.5 text-xs ${
            notice.type === 'ok'
              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
              : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Providers Table */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EAF2]">Provider Adapters</h2>
        <div className="overflow-x-auto rounded-lg border border-[#1F2532] bg-[#0F1218]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F2532] text-[#98A2B3]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Provider</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Credentials</th>
                <th className="px-4 py-2.5 font-medium">Notes</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2532]">
              {providers.map((p) => {
                const canConfigure = p.providerType !== 'gemini' && p.providerType !== 'ollama';
                const isEditing = editingProviderId === p.id;
                return (
                  <Fragment key={p.id}>
                    <tr className="hover:bg-[#141821]">
                      <td className="px-4 py-3 font-medium text-[#E6EAF2]">
                        <div>{p.name}</div>
                        <div className="font-mono text-[11px] text-[#667085]">{p.providerType}</div>
                      </td>
                      <td className="px-4 py-3">
                        {p.status === 'connected' ? (
                          <span className="flex items-center gap-1.5 text-[#6EE7B7]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Connected
                          </span>
                        ) : p.status === 'companion_required' ? (
                          <span className="text-[#93C5FD]">Companion required</span>
                        ) : p.status === 'error' ? (
                          <span className="flex items-center gap-1.5 text-[#FCA5A5]" title={p.lastError}>
                            <AlertCircle className="h-3.5 w-3.5" />
                            Error
                          </span>
                        ) : (
                          <span className="text-[#F59E0B]">Unconfigured</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#98A2B3]">
                        {p.providerType === 'gemini'
                          ? 'Server secret (GEMINI_API_KEY)'
                          : p.providerType === 'ollama'
                            ? 'Windows Companion bridge'
                            : p.hasCredentials
                              ? p.keySource === 'session_vault'
                                ? 'Session vault (encrypted)'
                                : `Env (${p.envVarName})`
                              : p.envVarName || 'Missing'}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-[#98A2B3]">{p.lastError || p.notes}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {canConfigure && (
                            <button
                              type="button"
                              onClick={() => openProviderConfig(p)}
                              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium ${
                                isEditing
                                  ? 'border-[#3B82F6] bg-[#3B82F6]/15 text-[#93C5FD]'
                                  : 'border-[#262D3B] bg-[#141821] text-[#E6EAF2] hover:bg-[#1E2534]'
                              }`}
                            >
                              <KeyRound className="h-3 w-3" />
                              <span>Configure</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDiscover(p)}
                            disabled={busyId === p.id}
                            className="rounded border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-[11px] text-[#E6EAF2] hover:bg-[#1E2534] disabled:opacity-50"
                          >
                            {busyId === p.id ? 'Checking...' : 'Discover'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleProvider(p)}
                            className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                              p.enabled
                                ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
                                : 'border-[#262D3B] bg-[#0B0D11] text-[#98A2B3]'
                            }`}
                          >
                            {p.enabled ? 'Active' : 'Disabled'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {canConfigure && isEditing && (
                      <tr className="bg-[#0B0D11]">
                        <td colSpan={5} className="px-4 py-3.5">
                          <div className="flex flex-wrap items-end gap-3">
                            <div className="min-w-[220px] flex-1 space-y-1">
                              <label className="block text-[11px] font-medium text-[#98A2B3]">
                                Session API Key ({p.name})
                              </label>
                              <input
                                type="password"
                                value={editApiKey}
                                onChange={(e) => setEditApiKey(e.target.value)}
                                placeholder={p.hasCredentials ? 'Leave blank to keep existing key' : `Enter ${p.envVarName || 'API token'}`}
                                className="w-full rounded border border-[#262D3B] bg-[#131720] px-3 py-1.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
                              />
                            </div>
                            <div className="min-w-[240px] flex-1 space-y-1">
                              <label className="block text-[11px] font-medium text-[#98A2B3]">
                                HTTPS Base URL{p.providerType === 'freellmapi' ? ' (required public host)' : ' (optional override)'}
                              </label>
                              <input
                                type="url"
                                value={editBaseUrl}
                                onChange={(e) => setEditBaseUrl(e.target.value)}
                                placeholder={p.providerType === 'freellmapi' ? 'https://your-freellmapi-host.example/v1' : p.baseUrl || 'https://api.example.com/v1'}
                                className="w-full rounded border border-[#262D3B] bg-[#131720] px-3 py-1.5 font-mono text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleSaveProviderConfig(p)}
                                disabled={savingProvider}
                                className="rounded bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                              >
                                {savingProvider ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProviderId(null);
                                  setEditApiKey('');
                                  setEditBaseUrl('');
                                }}
                                className="rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#CBD2DF] hover:bg-[#1E2534]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                          <p className="mt-2 text-[11px] text-[#667085]">
                            Encrypted in server memory for this active session only — never written to disk. For persistent keys, configure environment variables in Settings &gt; Secrets.
                          </p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Models & Routing Split */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Discovered Models</h2>
          <div className="divide-y divide-[#1F2532] rounded-lg border border-[#1F2532] bg-[#0F1218]">
            {models.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#E6EAF2]">
                    <span className="truncate">{m.displayName}</span>
                    {m.tier === 'paid_required' && (
                      <span className="text-[11px] text-[#F59E0B]">Paid key</span>
                    )}
                    {m.tier === 'local' && (
                      <span className="text-[11px] text-[#93C5FD]">Local PC</span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#667085]">
                    {m.modelName} · {m.providerType}
                    {typeof m.lastLatencyMs === 'number' ? ` · ${m.lastLatencyMs}ms` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleToggleModel(m)}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                    m.enabled
                      ? 'border-[#3B82F6]/50 bg-[#3B82F6]/15 text-[#93C5FD]'
                      : 'border-[#262D3B] bg-[#0B0D11] text-[#667085] hover:text-[#CBD2DF]'
                  }`}
                >
                  {m.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Task Routing Policies</h2>
          <div className="divide-y divide-[#1F2532] rounded-lg border border-[#1F2532] bg-[#0F1218]">
            {policies.map((pol) => (
              <div key={pol.taskType} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="text-xs font-medium text-[#E6EAF2]">{pol.label}</div>
                  <div className="text-[11px] text-[#667085]">
                    Fallbacks: {pol.fallbackModelIds.length}
                  </div>
                </div>
                <select
                  value={pol.primaryModelId}
                  onChange={(e) => void handleUpdateRoute(pol, e.target.value)}
                  className="rounded border border-[#262D3B] bg-[#0B0D11] px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName} ({m.providerType})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Add External OpenAI-Compatible Provider + Gateway Test */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-[#1F2532] bg-[#0F1218] p-5">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Add Custom Endpoint</h2>
          <p className="text-xs text-[#98A2B3]">
            Connect OpenAI-compatible HTTPS endpoints (public hosts only). Optional session tokens remain encrypted in server memory and are never written to disk.
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={newProvName}
              onChange={(e) => setNewProvName(e.target.value)}
              placeholder="Display name (e.g. Groq)"
              className="rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
            />
            <select
              value={newProvType}
              onChange={(e) => setNewProvType(e.target.value as ProviderId)}
              className="rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
            >
              <option value="custom">Custom OpenAI-Compatible</option>
              <option value="freellmapi">FreeLLMAPI (Hosted HTTPS)</option>
              <option value="groq">Groq (Free Tier)</option>
              <option value="openrouter">OpenRouter (Free Models)</option>
              <option value="cerebras">Cerebras (Free Tier)</option>
              <option value="mistral">Mistral AI (Free Tier)</option>
              <option value="nvidia">NVIDIA NIM</option>
              <option value="huggingface">Hugging Face Router</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
            </select>
          </div>
          <input
            type="url"
            value={newProvUrl}
            onChange={(e) => setNewProvUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            className="w-full rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs font-mono text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
          />
          <input
            type="password"
            value={newProvKey}
            onChange={(e) => setNewProvKey(e.target.value)}
            placeholder="Optional session token (external providers only)"
            className="w-full rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleAddProvider()}
            className="flex items-center gap-1.5 rounded bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Register Provider</span>
          </button>
        </section>

        <section className="space-y-3 rounded-lg border border-[#1F2532] bg-[#0F1218] p-5">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">Gateway Test Call</h2>
          <p className="text-xs text-[#98A2B3]">
            Executes a live request through the active routing policy and fallback chain.
          </p>
          <textarea
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            rows={3}
            className="w-full rounded border border-[#262D3B] bg-[#0B0D11] p-2.5 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleRunTest()}
            disabled={testing}
            className="flex items-center gap-1.5 rounded border border-[#2B4C86] bg-[#3B82F6]/15 px-3.5 py-1.5 text-xs font-medium text-[#93C5FD] hover:bg-[#3B82F6]/25 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{testing ? 'Sending...' : 'Test Active Route'}</span>
          </button>
          {testResult && (
            <pre className="whitespace-pre-wrap rounded border border-[#1F2532] bg-[#0B0D11] p-3 font-mono text-[11px] text-[#CBD2DF]">
              {testResult}
            </pre>
          )}
        </section>
      </div>
    </div>
  );
}
