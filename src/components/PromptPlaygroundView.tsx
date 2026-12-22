import {
  AlertTriangle,
  ArrowUp,
  KeyRound,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { type DragEvent, useCallback, useEffect, useState } from 'react';
import type { ModelEntry, ProviderConfig, ReferenceAttachment, RoutingPolicy, TaskRouteType } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import { processUploadedFile, ReferencePicker, toGatewayAttachments } from './ReferencePicker.tsx';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  referenceNames?: string[];
  modelUsed?: string;
  providerUsed?: string;
  latencyMs?: number;
  fallbackUsed?: boolean;
  attempts?: Array<{ modelId: string; providerType: string; status: 'ok' | 'error'; error?: string }>;
  createdAt: string;
}

interface PromptPlaygroundViewProps {
  onOpenGateway: () => void;
}

const STARTER_PROMPTS = [
  'Write a clean TypeScript debounce utility with unit tests',
  'Design a minimal REST API schema for a bookmark manager',
  'Explain how JWT refresh token rotation protects web apps',
];

export function PromptPlaygroundView({ onOpenGateway }: PromptPlaygroundViewProps) {
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [policies, setPolicies] = useState<RoutingPolicy[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [systemInstruction, setSystemInstruction] = useState(
    'You are a concise senior software engineer. Provide accurate, runnable answers with no filler.',
  );
  const [taskType, setTaskType] = useState<TaskRouteType>('explanation');
  const [modelOverride, setModelOverride] = useState<string>('');
  const [showSettings, setShowSettings] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<ReferenceAttachment[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);

  const loadGateway = useCallback(async () => {
    try {
      const res = await apiRequest<{
        providers: ProviderConfig[];
        models: ModelEntry[];
        routingPolicies: RoutingPolicy[];
      }>('/api/gateway/state');
      setProviders(res.providers);
      setModels(res.models);
      setPolicies(res.routingPolicies);
    } catch {
      // handled gracefully when sending
    }
  }, []);

  useEffect(() => {
    void loadGateway();
  }, [loadGateway]);

  const connectedProviders = providers.filter((p) => p.status === 'connected' && p.enabled);
  const enabledModels = models.filter((m) => m.enabled);
  const activePolicy = policies.find((p) => p.taskType === taskType);

  const handleSend = async (textOverride?: string) => {
    const trimmed = (textOverride ?? prompt).trim();
    if (!trimmed || sending) return;

    const gatewayAttachments = toGatewayAttachments(attachments);
    const refNames = attachments.map((a) => a.name);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      referenceNames: refNames.length > 0 ? refNames : undefined,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setPrompt('');
    setAttachments([]);
    setError(null);
    setSending(true);

    const conversationContext = nextHistory
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n');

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
          taskType,
          prompt: conversationContext,
          systemInstruction: systemInstruction.trim() || undefined,
          ...(modelOverride ? { modelIdOverride: modelOverride } : {}),
          ...(gatewayAttachments.length > 0 ? { attachments: gatewayAttachments } : {}),
        }),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.text,
          modelUsed: res.modelUsed,
          providerUsed: res.providerUsed,
          latencyMs: res.latencyMs,
          fallbackUsed: res.fallbackUsed,
          attempts: res.attempts,
          createdAt: new Date().toISOString(),
        },
      ]);
      void loadGateway();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed across all active free models.');
    } finally {
      setSending(false);
    }
  };

  const fallbackOrderNames = activePolicy
    ? [activePolicy.primaryModelId, ...activePolicy.fallbackModelIds]
        .map((id) => models.find((m) => m.id === id))
        .filter((m): m is ModelEntry => Boolean(m))
    : [];

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[#0B0D11]">
      {/* Center Prompt Canvas */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sub-bar */}
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#1E2430] bg-[#0E1116] px-4">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-semibold text-[#E6EAF2]">Prompt Studio</span>
            <span className="text-[#4B5565]">·</span>
            <span className="font-mono text-[11px] text-[#8A94A6] tabular-nums">
              {modelOverride
                ? models.find((m) => m.id === modelOverride)?.modelName || 'Selected model'
                : `Auto fallback (${connectedProviders.length} connected)`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                className="flex items-center gap-1.5 rounded-md border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-[11px] text-[#CBD2DF] hover:text-white"
                title="Clear conversation"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                showSettings
                  ? 'border-[#3B82F6]/50 bg-[#3B82F6]/15 text-[#93C5FD]'
                  : 'border-[#262D3B] bg-[#141821] text-[#CBD2DF] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Run settings</span>
            </button>
          </div>
        </div>

        {/* Message Thread */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-5">
            {messages.length === 0 ? (
              <div className="pt-12 text-center space-y-6">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[#262D3B] bg-[#131720]">
                  <Sparkles className="h-5 w-5 text-[#3B82F6]" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-2xl font-semibold tracking-tight text-[#E6EAF2]">
                    Chat with free AI models
                  </h1>
                  <p className="text-xs text-[#8A94A6]">
                    Requests run through your active fallback chain automatically if a free model hits a rate limit.
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3 text-left">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => void handleSend(item)}
                      className="rounded-xl border border-[#1E2430] bg-[#12161F] p-3.5 text-xs leading-relaxed text-[#CBD2DF] hover:border-[#2E3A52] hover:bg-[#171C27] transition-colors"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={
                    msg.role === 'user'
                      ? 'ml-auto max-w-[82%] rounded-2xl border border-[#2A3346] bg-[#161C28] px-4 py-3 text-sm text-[#E6EAF2]'
                      : 'space-y-2 rounded-xl border border-[#1E2430] bg-[#0F1218] px-5 py-4 text-sm text-[#DCE2EE]'
                  }
                >
                  {msg.role === 'assistant' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A202B] pb-2 text-[11px] font-mono text-[#7D8799]">
                      <span>
                        {msg.providerUsed} · {msg.modelUsed}
                      </span>
                      <div className="flex items-center gap-2.5 tabular-nums">
                        {msg.fallbackUsed && (
                          <span
                            className="text-[#F59E0B] font-medium"
                            title={
                              msg.attempts
                                ?.map((a) => `${a.modelId}: ${a.status}${a.error ? ` (${a.error})` : ''}`)
                                .join('\n') || 'Switched to fallback model'
                            }
                          >
                            Switched
                          </span>
                        )}
                        {typeof msg.latencyMs === 'number' && <span>{msg.latencyMs}ms</span>}
                      </div>
                    </div>
                  )}
                  <div className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</div>
                  {msg.role === 'user' && msg.referenceNames && msg.referenceNames.length > 0 && (
                    <div className="mt-2 truncate border-t border-[#2A3346] pt-1.5 font-mono text-[10px] text-[#93C5FD]">
                      Refs: {msg.referenceNames.join(', ')}
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="rounded-xl border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-4 py-3 text-xs text-[#BFDBFE]">
                Routing through free model fallback chain...
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1.5">
                  <div>{error}</div>
                  <button
                    type="button"
                    onClick={onOpenGateway}
                    className="inline-flex items-center gap-1 text-[#93C5FD] hover:underline"
                  >
                    <KeyRound className="h-3 w-3" />
                    <span>Configure free provider API keys</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Rounded Prompt Composer */}
        <div className="shrink-0 px-4 pb-5 pt-2 sm:px-8">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e: DragEvent<HTMLDivElement>) => {
              e.preventDefault();
              setIsDragOver(false);
              const files = Array.from(e.dataTransfer.files ?? []);
              if (files.length === 0) return;
              void (async () => {
                try {
                  const added: ReferenceAttachment[] = [];
                  for (const file of files) {
                    const res = await processUploadedFile(file, 'upload');
                    added.push(res.attachment);
                  }
                  setAttachments((prev) => [...prev, ...added].slice(0, 10));
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to attach dropped file.');
                }
              })();
            }}
            className={`mx-auto max-w-3xl rounded-2xl border p-3 shadow-lg transition-colors space-y-2 ${
              isDragOver
                ? 'border-[#3B82F6] bg-[#162135]'
                : 'border-[#262D3B] bg-[#131720] focus-within:border-[#3B82F6]'
            }`}
          >
            <ReferencePicker attachments={attachments} onChange={setAttachments} />
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              rows={2}
              placeholder="Ask anything or drop files, ZIPs, PDFs, or photos here..."
              className="w-full resize-none bg-transparent text-sm text-[#E6EAF2] placeholder:text-[#667085] focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] text-[#667085]">
                <span className="font-mono">Ctrl/Cmd + Enter</span>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => void loadGateway()}
                  className="inline-flex items-center gap-1 hover:text-[#CBD2DF]"
                  title="Refresh connected free models"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{connectedProviders.length} ready</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={sending || !prompt.trim()}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#3B82F6] text-white hover:bg-[#2563EB] disabled:opacity-40 transition-colors"
                aria-label="Send prompt"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Run Settings Drawer */}
      {showSettings && (
        <aside className="hidden w-[290px] shrink-0 flex-col border-l border-[#1E2430] bg-[#0E1116] p-4 space-y-5 overflow-y-auto lg:flex">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[#98A2B3]">Run settings</h2>
            <button
              type="button"
              onClick={onOpenGateway}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#60A5FA] hover:underline"
            >
              <KeyRound className="h-3 w-3" />
              <span>API keys</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#CBD2DF]">Model</label>
            <select
              value={modelOverride}
              onChange={(e) => setModelOverride(e.target.value)}
              className="w-full rounded-lg border border-[#262D3B] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
            >
              <option value="">Auto (Free Fallback Chain)</option>
              {enabledModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.providerType})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#CBD2DF]">Routing mode</label>
            <select
              value={taskType}
              onChange={(e) => setTaskType(e.target.value as TaskRouteType)}
              className="w-full rounded-lg border border-[#262D3B] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
            >
              <option value="explanation">General / Explanation</option>
              <option value="code_generation">Code Generation</option>
              <option value="architecture">Architecture</option>
              <option value="debugging">Debugging</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#CBD2DF]">System instructions</label>
            <textarea
              value={systemInstruction}
              onChange={(e) => setSystemInstruction(e.target.value)}
              rows={4}
              placeholder="Optional instructions for the model..."
              className="w-full resize-none rounded-lg border border-[#262D3B] bg-[#0B0D11] p-2.5 text-xs leading-relaxed text-[#E6EAF2] placeholder:text-[#667085] focus:border-[#3B82F6] focus:outline-none"
            />
          </div>

          <div className="space-y-2 border-t border-[#1E2430] pt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#CBD2DF]">Auto-switch order</span>
              <span className="font-mono text-[11px] text-[#667085] tabular-nums">
                {connectedProviders.length}/{providers.length} active
              </span>
            </div>
            <div className="divide-y divide-[#1A202B] rounded-lg border border-[#1E2430] bg-[#0B0D11]">
              {fallbackOrderNames.slice(0, 7).map((m, idx) => {
                const prov = providers.find((p) => p.id === m.providerId);
                const ready = Boolean(prov && prov.status === 'connected' && prov.enabled && m.enabled);
                return (
                  <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
                    <span className="min-w-0 truncate text-[#CBD2DF]">
                      <span className="mr-1.5 font-mono text-[#667085] tabular-nums">{idx + 1}.</span>
                      {m.displayName}
                    </span>
                    <span className={`shrink-0 font-mono text-[10px] ${ready ? 'text-[#6EE7B7]' : 'text-[#556072]'}`}>
                      {ready ? 'ready' : 'key needed'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
