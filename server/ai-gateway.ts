import { GoogleGenAI } from '@google/genai';
import type {
  GatewayCompletionRequest,
  GatewayCompletionResponse,
  ModelEntry,
  ProviderConfig,
  ProviderId,
  RoutingPolicy,
  TaskRouteType,
} from '../shared/types.ts';
import { loadDb, recordAudit, saveDb } from './db.ts';
import {
  getSessionSecret,
  hasSessionSecret,
  safeId,
  setSessionSecret,
  validateExternalHttpsUrl,
} from './security.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function resolveProviderKey(provider: ProviderConfig): { key?: string; source: ProviderConfig['keySource'] } {
  if (provider.providerType === 'ollama') {
    return { key: undefined, source: 'companion' };
  }
  if (provider.providerType === 'gemini') {
    const envVal = process.env.GEMINI_API_KEY;
    const valid = Boolean(envVal && envVal.trim() !== '' && envVal !== 'MY_GEMINI_API_KEY');
    return { key: valid ? envVal : undefined, source: 'env' };
  }
  if (hasSessionSecret(provider.id)) {
    return { key: getSessionSecret(provider.id), source: 'session_vault' };
  }
  if (provider.envVarName && process.env[provider.envVarName]?.trim()) {
    return { key: process.env[provider.envVarName]!.trim(), source: 'env' };
  }
  return { key: undefined, source: 'none' };
}

export function refreshProviderStatuses(): ProviderConfig[] {
  const db = loadDb();
  for (const p of db.providers) {
    if (p.providerType === 'ollama') {
      p.hasCredentials = false;
      p.keySource = 'companion';
      p.status = 'companion_required';
      continue;
    }
    if (p.providerType === 'freellmapi' && !p.baseUrl && process.env.FREELLMAPI_BASE_URL?.trim()) {
      try {
        p.baseUrl = validateExternalHttpsUrl(process.env.FREELLMAPI_BASE_URL.trim()).toString().replace(/\/$/, '');
      } catch (err) {
        p.lastError = err instanceof Error ? err.message : 'Invalid FREELLMAPI_BASE_URL';
      }
    }
    const { key, source } = resolveProviderKey(p);
    p.keySource = source;
    p.hasCredentials = Boolean(key);
    const needsBaseUrl = p.providerType === 'freellmapi' || p.providerType === 'custom';
    if (!key || (needsBaseUrl && !p.baseUrl)) {
      p.status = 'unconfigured';
    } else if (p.status !== 'error') {
      p.status = 'connected';
    }
  }
  saveDb();
  return db.providers;
}

export function listGatewayState(): {
  providers: ProviderConfig[];
  models: ModelEntry[];
  routingPolicies: RoutingPolicy[];
} {
  const providers = refreshProviderStatuses();
  const db = loadDb();
  return {
    providers,
    models: db.models,
    routingPolicies: db.routingPolicies,
  };
}

export function addCustomProvider(input: {
  name: string;
  providerType: ProviderId;
  baseUrl?: string;
  sessionApiKey?: string;
}): ProviderConfig {
  const db = loadDb();
  if (input.providerType === 'gemini') {
    throw new Error('Gemini is already managed via the server GEMINI_API_KEY secret.');
  }
  let validatedUrl: string | undefined;
  if (input.providerType !== 'ollama') {
    if (input.baseUrl && input.baseUrl.trim()) {
      validatedUrl = validateExternalHttpsUrl(input.baseUrl.trim()).toString().replace(/\/$/, '');
    } else if (input.providerType === 'groq') {
      validatedUrl = 'https://api.groq.com/openai/v1';
    } else if (input.providerType === 'cerebras') {
      validatedUrl = 'https://api.cerebras.ai/v1';
    } else if (input.providerType === 'mistral') {
      validatedUrl = 'https://api.mistral.ai/v1';
    } else if (input.providerType === 'nvidia') {
      validatedUrl = 'https://integrate.api.nvidia.com/v1';
    } else if (input.providerType === 'huggingface') {
      validatedUrl = 'https://router.huggingface.co/v1';
    } else if (input.providerType === 'openai') {
      validatedUrl = 'https://api.openai.com/v1';
    } else if (input.providerType === 'anthropic') {
      validatedUrl = 'https://api.anthropic.com/v1';
    } else if (input.providerType === 'openrouter') {
      validatedUrl = 'https://openrouter.ai/api/v1';
    } else if (input.providerType === 'freellmapi') {
      const envBase = process.env.FREELLMAPI_BASE_URL?.trim();
      if (envBase) {
        validatedUrl = validateExternalHttpsUrl(envBase).toString().replace(/\/$/, '');
      } else {
        throw new Error(
          'FreeLLMAPI requires a hosted public https://.../v1 base URL (local loopback URLs cannot be reached from the cloud server).',
        );
      }
    }
  } else {
    validatedUrl = 'http://127.0.0.1:11434';
  }

  const id = safeId('prov');
  if (input.sessionApiKey && input.sessionApiKey.trim()) {
    setSessionSecret(id, input.sessionApiKey.trim());
  }

  const hasKey = Boolean(input.sessionApiKey?.trim());
  const ready = input.providerType !== 'ollama' && hasKey && Boolean(validatedUrl);
  const provider: ProviderConfig = {
    id,
    providerType: input.providerType,
    name: input.name.trim(),
    baseUrl: validatedUrl,
    enabled: ready,
    keySource: input.providerType === 'ollama' ? 'companion' : hasKey ? 'session_vault' : 'none',
    hasCredentials: hasKey,
    status:
      input.providerType === 'ollama'
        ? 'companion_required'
        : ready
          ? 'connected'
          : 'unconfigured',
    notes:
      input.providerType === 'ollama'
        ? 'Routed through DevOS Windows Local Companion.'
        : input.providerType === 'freellmapi'
          ? 'Hosted OpenAI-compatible FreeLLMAPI endpoint (auto model router).'
          : 'Session-scoped encrypted credential stored in server memory only.',
  };

  db.providers.push(provider);
  saveDb();
  recordAudit('gateway.provider_add', 'user', provider.name, 'success', `Type: ${provider.providerType}`);
  return provider;
}

export function updateProviderSettings(
  providerId: string,
  patch: { enabled?: boolean; sessionApiKey?: string; baseUrl?: string },
): ProviderConfig {
  const db = loadDb();
  const provider = db.providers.find((p) => p.id === providerId);
  if (!provider) throw new Error('Provider not found.');

  if (typeof patch.enabled === 'boolean') {
    provider.enabled = patch.enabled;
  }
  if (patch.baseUrl !== undefined && provider.providerType !== 'gemini' && provider.providerType !== 'ollama') {
    const trimmedUrl = patch.baseUrl.trim();
    if (trimmedUrl) {
      provider.baseUrl = validateExternalHttpsUrl(trimmedUrl).toString().replace(/\/$/, '');
    } else if (provider.providerType === 'freellmapi' || provider.providerType === 'custom') {
      provider.baseUrl = '';
    }
  }
  if (patch.sessionApiKey !== undefined && provider.providerType !== 'gemini' && provider.providerType !== 'ollama') {
    if (patch.sessionApiKey.trim()) {
      setSessionSecret(provider.id, patch.sessionApiKey.trim());
      provider.hasCredentials = true;
      provider.keySource = 'session_vault';
      provider.lastError = undefined;
    }
  }
  if (provider.providerType !== 'gemini' && provider.providerType !== 'ollama') {
    const { key } = resolveProviderKey(provider);
    provider.hasCredentials = Boolean(key);
    const needsBaseUrl = provider.providerType === 'freellmapi' || provider.providerType === 'custom';
    if (!key || (needsBaseUrl && !provider.baseUrl)) {
      provider.status = 'unconfigured';
    } else {
      provider.status = 'connected';
      provider.lastError = undefined;
    }
  }
  saveDb();
  recordAudit('gateway.provider_update', 'user', provider.name, 'success');
  return provider;
}

export function toggleModel(modelId: string, enabled: boolean): ModelEntry {
  const db = loadDb();
  const model = db.models.find((m) => m.id === modelId);
  if (!model) throw new Error('Model not found.');
  model.enabled = enabled;
  saveDb();
  recordAudit('gateway.model_toggle', 'user', model.modelName, 'success', enabled ? 'enabled' : 'disabled');
  return model;
}

export function updateRoutingPolicy(
  taskType: TaskRouteType,
  primaryModelId: string,
  fallbackModelIds: string[],
): RoutingPolicy {
  const db = loadDb();
  const policy = db.routingPolicies.find((r) => r.taskType === taskType);
  if (!policy) throw new Error(`Routing policy "${taskType}" not found.`);
  policy.primaryModelId = primaryModelId;
  policy.fallbackModelIds = fallbackModelIds.filter((id) => id !== primaryModelId);
  saveDb();
  recordAudit('gateway.routing_update', 'user', taskType, 'success', `Primary: ${primaryModelId}`);
  return policy;
}

export async function discoverProviderModels(providerId: string): Promise<{ discovered: number; models: ModelEntry[]; message: string }> {
  const db = loadDb();
  const provider = db.providers.find((p) => p.id === providerId);
  if (!provider) throw new Error('Provider not found.');

  if (provider.providerType === 'gemini') {
    const geminiModels = db.models.filter((m) => m.providerId === provider.id);
    provider.lastCheckedAt = new Date().toISOString();
    const { key } = resolveProviderKey(provider);
    provider.hasCredentials = Boolean(key);
    provider.status = key ? 'connected' : 'unconfigured';
    saveDb();
    return {
      discovered: geminiModels.length,
      models: geminiModels,
      message: key
        ? `Verified ${geminiModels.length} Gemini catalog models (server-side GEMINI_API_KEY detected).`
        : 'GEMINI_API_KEY is not configured in server secrets; showing standard catalog definitions.',
    };
  }

  if (provider.providerType === 'ollama') {
    return {
      discovered: 0,
      models: db.models.filter((m) => m.providerId === provider.id),
      message: 'Local Ollama model discovery requires an active DevOS Windows Local Companion connection.',
    };
  }

  const { key } = resolveProviderKey(provider);
  if (!key) {
    throw new Error(`No credentials available for ${provider.name}. Set ${provider.envVarName || 'a session key'} first.`);
  }

  if (!provider.baseUrl) {
    throw new Error(`No base URL configured for ${provider.name}.`);
  }

  const base = validateExternalHttpsUrl(provider.baseUrl);
  const endpoint = new URL(`${base.toString().replace(/\/$/, '')}/models`);

  if (provider.providerType === 'anthropic') {
    const resp = await fetch(endpoint, {
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      const txt = await resp.text();
      provider.status = 'error';
      provider.lastError = `HTTP ${resp.status}: ${txt.slice(0, 180)}`;
      saveDb();
      throw new Error(provider.lastError);
    }
    const json = (await resp.json()) as { data?: Array<{ id: string; display_name?: string }> };
    const list = json.data ?? [];
    for (const item of list.slice(0, 20)) {
      if (!db.models.some((m) => m.providerId === provider.id && m.modelName === item.id)) {
        db.models.push({
          id: safeId('mod'),
          providerId: provider.id,
          providerType: 'anthropic',
          modelName: item.id,
          displayName: item.display_name || item.id,
          enabled: false,
          capabilities: ['code', 'reasoning'],
          tier: 'standard',
          isDiscovered: true,
        });
      }
    }
    provider.status = 'connected';
    provider.lastError = undefined;
    provider.lastCheckedAt = new Date().toISOString();
    saveDb();
    return {
      discovered: list.length,
      models: db.models.filter((m) => m.providerId === provider.id),
      message: `Discovered ${list.length} models from ${provider.name}.`,
    };
  }

  // OpenAI-compatible discovery (OpenAI, OpenRouter, custom)
  const resp = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    const txt = await resp.text();
    provider.status = 'error';
    provider.lastError = `HTTP ${resp.status}: ${txt.slice(0, 180)}`;
    saveDb();
    throw new Error(provider.lastError);
  }
  const json = (await resp.json()) as { data?: Array<{ id: string }> };
  const list = (json.data ?? []).slice(0, 25);
  for (const item of list) {
    if (!db.models.some((m) => m.providerId === provider.id && m.modelName === item.id)) {
      db.models.push({
        id: safeId('mod'),
        providerId: provider.id,
        providerType: provider.providerType,
        modelName: item.id,
        displayName: item.id,
        enabled: false,
        capabilities: ['code', 'reasoning'],
        tier: 'standard',
        isDiscovered: true,
      });
    }
  }
  provider.status = 'connected';
  provider.lastError = undefined;
  provider.lastCheckedAt = new Date().toISOString();
  saveDb();
  return {
    discovered: list.length,
    models: db.models.filter((m) => m.providerId === provider.id),
    message: `Discovered ${list.length} models from ${provider.name}.`,
  };
}

function buildMergedPromptWithTextRefs(req: GatewayCompletionRequest): string {
  const textRefs = (req.attachments ?? []).filter((a) => a.kind === 'text' && a.textContent?.trim());
  if (textRefs.length === 0) return req.prompt;
  const sections = textRefs.map((ref) => `=== Reference: ${ref.name} (${ref.mimeType}) ===\n${ref.textContent!.slice(0, 28000)}`);
  return `${req.prompt}\n\nAttached Reference Files:\n\n${sections.join('\n\n')}`;
}

async function invokeSingleModel(
  provider: ProviderConfig,
  model: ModelEntry,
  req: GatewayCompletionRequest,
): Promise<string> {
  const mergedPrompt = buildMergedPromptWithTextRefs(req);
  const imageRefs = (req.attachments ?? []).filter((a) => a.kind === 'image' && a.dataBase64);
  const pdfRefs = (req.attachments ?? []).filter((a) => a.kind === 'pdf' && a.dataBase64);

  if (provider.providerType === 'gemini') {
    const ai = getGeminiClient();
    const hasBinaryRefs = imageRefs.length > 0 || pdfRefs.length > 0;
    const inputPayload = hasBinaryRefs
      ? [
          ...imageRefs.map((img) => ({
            type: 'image' as const,
            mime_type: img.mimeType || 'image/png',
            data: img.dataBase64!,
          })),
          ...pdfRefs.map((doc) => ({
            type: 'document' as const,
            mime_type: 'application/pdf',
            data: doc.dataBase64!,
          })),
          { type: 'text' as const, text: mergedPrompt },
        ]
      : mergedPrompt;

    const interaction = await ai.interactions.create({
      model: model.modelName,
      input: inputPayload,
      system_instruction: req.systemInstruction,
      store: false,
      ...(req.jsonSchema
        ? {
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: req.jsonSchema,
            },
          }
        : {}),
    });
    const text = interaction.output_text;
    if (!text) {
      throw new Error(`Model ${model.modelName} returned an empty response.`);
    }
    return text;
  }

  if (provider.providerType === 'ollama') {
    throw new Error('Local Ollama inference requires the DevOS Windows Local Companion to be paired and online.');
  }

  const { key } = resolveProviderKey(provider);
  if (!key) {
    throw new Error(`Credentials missing for provider "${provider.name}".`);
  }
  if (!provider.baseUrl) {
    throw new Error(`Endpoint URL missing for provider "${provider.name}".`);
  }

  const base = validateExternalHttpsUrl(provider.baseUrl);
  const baseStr = base.toString().replace(/\/$/, '');

  if (provider.providerType === 'anthropic') {
    const contentBlocks: Array<Record<string, unknown>> = [
      ...imageRefs.map((img) => ({
        type: 'image',
        source: {
          type: 'base64',
          media_type: img.mimeType || 'image/png',
          data: img.dataBase64!,
        },
      })),
      { type: 'text', text: mergedPrompt },
    ];
    const resp = await fetch(`${baseStr}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: model.modelName,
        max_tokens: 4096,
        system: req.systemInstruction,
        messages: [{ role: 'user', content: contentBlocks }],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!resp.ok) {
      throw new Error(`Anthropic HTTP ${resp.status}: ${(await resp.text()).slice(0, 240)}`);
    }
    const data = (await resp.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
    if (!text) throw new Error('Anthropic returned an empty message.');
    return text;
  }

  const userContent =
    imageRefs.length > 0
      ? [
          { type: 'text', text: mergedPrompt },
          ...imageRefs.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:${img.mimeType || 'image/png'};base64,${img.dataBase64!}` },
          })),
        ]
      : mergedPrompt;

  const resp = await fetch(`${baseStr}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: model.modelName,
      messages: [
        ...(req.systemInstruction ? [{ role: 'system', content: req.systemInstruction }] : []),
        { role: 'user', content: userContent },
      ],
      ...(req.jsonSchema ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!resp.ok) {
    throw new Error(`${provider.name} HTTP ${resp.status}: ${(await resp.text()).slice(0, 240)}`);
  }
  const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error(`${provider.name} returned an empty completion.`);
  return text;
}

export async function runGatewayCompletion(req: GatewayCompletionRequest): Promise<GatewayCompletionResponse> {
  const db = loadDb();
  const candidates: string[] = [];

  if (req.modelIdOverride) {
    candidates.push(req.modelIdOverride);
  } else {
    const policy = db.routingPolicies.find((p) => p.taskType === req.taskType);
    if (policy) {
      candidates.push(policy.primaryModelId, ...policy.fallbackModelIds);
    }
  }

  if (candidates.length === 0) {
    const firstEnabled = db.models.find((m) => m.enabled);
    if (firstEnabled) candidates.push(firstEnabled.id);
  }

  const attempts: GatewayCompletionResponse['attempts'] = [];
  let lastError = 'No enabled AI models are configured in the Unified AI Gateway.';

  for (let i = 0; i < candidates.length; i++) {
    const model = db.models.find((m) => m.id === candidates[i]);
    if (!model) continue;
    const provider = db.providers.find((p) => p.id === model.providerId);
    if (!provider || (!req.modelIdOverride && (!model.enabled || !provider.enabled))) {
      continue;
    }
    const { key } = resolveProviderKey(provider);
    if (!req.modelIdOverride && !key) {
      continue;
    }

    const start = Date.now();
    try {
      const text = await invokeSingleModel(provider, model, req);
      const latencyMs = Date.now() - start;
      model.lastLatencyMs = latencyMs;
      provider.status = 'connected';
      provider.lastError = undefined;
      provider.lastCheckedAt = new Date().toISOString();
      saveDb();
      attempts.push({ modelId: model.modelName, providerType: provider.providerType, status: 'ok' });
      return {
        text,
        modelUsed: model.modelName,
        providerUsed: provider.name,
        fallbackUsed: i > 0,
        latencyMs,
        attempts,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = msg;
      provider.lastError = msg;
      provider.lastCheckedAt = new Date().toISOString();
      saveDb();
      attempts.push({ modelId: model.modelName, providerType: provider.providerType, status: 'error', error: msg });
    }
  }

  throw new Error(lastError);
}
