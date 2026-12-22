import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentTaskRun,
  AppBuildResult,
  ApprovalRequest,
  AuditEntry,
  DeploymentRecord,
  ModelEntry,
  ProjectSummary,
  ProviderConfig,
  RoutingPolicy,
} from '../shared/types.ts';
import { safeId } from './security.ts';

export const DATA_DIR = path.resolve(process.cwd(), '.devos-data');
const DB_FILE = path.join(DATA_DIR, 'state.json');
const SCHEMA_VERSION = 3;

export interface DevOSDatabaseState {
  schemaVersion: number;
  appliedMigrations: string[];
  projects: ProjectSummary[];
  providers: ProviderConfig[];
  models: ModelEntry[];
  routingPolicies: RoutingPolicy[];
  agentRuns: AgentTaskRun[];
  approvals: ApprovalRequest[];
  deployments: DeploymentRecord[];
  auditLog: AuditEntry[];
  buildHistory: AppBuildResult[];
  lastTestResults: Array<{ name: string; passed: boolean; detail: string; ranAt: string }>;
}

const DEFAULT_PROVIDERS: ProviderConfig[] = [
  {
    id: 'prov_gemini',
    providerType: 'gemini',
    name: 'Gemini (Google AI)',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'GEMINI_API_KEY',
    status: 'unconfigured',
    notes: 'Default free-tier Gemini adapter via server GEMINI_API_KEY secret.',
  },
  {
    id: 'prov_groq',
    providerType: 'groq',
    name: 'Groq (Free Tier)',
    baseUrl: 'https://api.groq.com/openai/v1',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'GROQ_API_KEY',
    status: 'unconfigured',
    notes: 'Fast free-tier cloud inference (Llama 3.3, Qwen Coder). Add GROQ_API_KEY in Settings > Secrets.',
  },
  {
    id: 'prov_openrouter',
    providerType: 'openrouter',
    name: 'OpenRouter (Free Models)',
    baseUrl: 'https://openrouter.ai/api/v1',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'OPENROUTER_API_KEY',
    status: 'unconfigured',
    notes: 'Aggregates many :free models (DeepSeek, Qwen, Llama, Mistral). Add OPENROUTER_API_KEY in Settings > Secrets.',
  },
  {
    id: 'prov_cerebras',
    providerType: 'cerebras',
    name: 'Cerebras (Free Tier)',
    baseUrl: 'https://api.cerebras.ai/v1',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'CEREBRAS_API_KEY',
    status: 'unconfigured',
    notes: 'High-speed free-tier OpenAI-compatible inference. Add CEREBRAS_API_KEY in Settings > Secrets.',
  },
  {
    id: 'prov_mistral',
    providerType: 'mistral',
    name: 'Mistral AI (Free Tier)',
    baseUrl: 'https://api.mistral.ai/v1',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'MISTRAL_API_KEY',
    status: 'unconfigured',
    notes: 'Free-tier developer API (Mistral Small, Codestral). Add MISTRAL_API_KEY in Settings > Secrets.',
  },
  {
    id: 'prov_nvidia',
    providerType: 'nvidia',
    name: 'NVIDIA NIM (Free Credits)',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'NVIDIA_API_KEY',
    status: 'unconfigured',
    notes: 'Free developer trial API credits for DeepSeek, Qwen, and Llama. Add NVIDIA_API_KEY in Settings > Secrets.',
  },
  {
    id: 'prov_huggingface',
    providerType: 'huggingface',
    name: 'Hugging Face Router',
    baseUrl: 'https://router.huggingface.co/v1',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'HF_TOKEN',
    status: 'unconfigured',
    notes: 'OpenAI-compatible router for open-weights models. Add HF_TOKEN in Settings > Secrets.',
  },
  {
    id: 'prov_freellmapi',
    providerType: 'freellmapi',
    name: 'FreeLLMAPI (Hosted HTTPS)',
    baseUrl: '',
    enabled: true,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'FREELLMAPI_KEY',
    status: 'unconfigured',
    notes: 'Connect a hosted HTTPS FreeLLMAPI URL + key (auto-routes across your aggregated free keys).',
  },
  {
    id: 'prov_openai',
    providerType: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    enabled: false,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'OPENAI_API_KEY',
    status: 'unconfigured',
    notes: 'Optional paid OpenAI API. Set OPENAI_API_KEY in Settings > Secrets.',
  },
  {
    id: 'prov_anthropic',
    providerType: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    enabled: false,
    keySource: 'env',
    hasCredentials: false,
    envVarName: 'ANTHROPIC_API_KEY',
    status: 'unconfigured',
    notes: 'Optional paid Anthropic API. Set ANTHROPIC_API_KEY in Settings > Secrets.',
  },
  {
    id: 'prov_ollama',
    providerType: 'ollama',
    name: 'Ollama (Local PC)',
    baseUrl: 'http://127.0.0.1:11434',
    enabled: false,
    keySource: 'companion',
    hasCredentials: false,
    status: 'companion_required',
    notes: 'Localhost models run on your Windows machine through the DevOS Windows Local Companion.',
  },
];

const DEFAULT_MODELS: ModelEntry[] = [
  {
    id: 'mod_gemini_helium',
    providerId: 'prov_gemini',
    providerType: 'gemini',
    modelName: 'gemini-helium',
    displayName: 'Gemini Helium',
    enabled: true,
    capabilities: ['code', 'reasoning', 'planning', 'streaming', 'json'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_gemini_flash_lite',
    providerId: 'prov_gemini',
    providerType: 'gemini',
    modelName: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash Lite',
    enabled: true,
    capabilities: ['code', 'explanation', 'streaming', 'json'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_gemini_neon',
    providerId: 'prov_gemini',
    providerType: 'gemini',
    modelName: 'gemini-4-neon',
    displayName: 'Gemini 4 Neon',
    enabled: false,
    capabilities: ['code', 'architecture', 'deep-reasoning', 'streaming', 'json'],
    tier: 'paid_required',
    isDiscovered: true,
  },
  {
    id: 'mod_gemini_carbon',
    providerId: 'prov_gemini',
    providerType: 'gemini',
    modelName: 'gemini-4-carbon',
    displayName: 'Gemini 4 Carbon',
    enabled: false,
    capabilities: ['debugging', 'security-audit', 'architecture', 'streaming', 'json'],
    tier: 'paid_required',
    isDiscovered: true,
  },
  {
    id: 'mod_groq_llama33',
    providerId: 'prov_groq',
    providerType: 'groq',
    modelName: 'llama-3.3-70b-versatile',
    displayName: 'Llama 3.3 70B (Groq Free)',
    enabled: true,
    capabilities: ['code', 'reasoning', 'json'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_groq_qwen_coder',
    providerId: 'prov_groq',
    providerType: 'groq',
    modelName: 'qwen-qwq-32b',
    displayName: 'Qwen QwQ 32B (Groq Free)',
    enabled: true,
    capabilities: ['code', 'reasoning'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_openrouter_free_llama',
    providerId: 'prov_openrouter',
    providerType: 'openrouter',
    modelName: 'meta-llama/llama-3.3-70b-instruct:free',
    displayName: 'Llama 3.3 70B :free (OpenRouter)',
    enabled: true,
    capabilities: ['code', 'reasoning', 'json'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_openrouter_free_deepseek',
    providerId: 'prov_openrouter',
    providerType: 'openrouter',
    modelName: 'deepseek/deepseek-chat-v3-0324:free',
    displayName: 'DeepSeek V3 :free (OpenRouter)',
    enabled: true,
    capabilities: ['code', 'reasoning', 'json'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_cerebras_llama33',
    providerId: 'prov_cerebras',
    providerType: 'cerebras',
    modelName: 'llama-3.3-70b',
    displayName: 'Llama 3.3 70B (Cerebras Free)',
    enabled: true,
    capabilities: ['code', 'reasoning'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_mistral_small',
    providerId: 'prov_mistral',
    providerType: 'mistral',
    modelName: 'mistral-small-latest',
    displayName: 'Mistral Small (Free Tier)',
    enabled: true,
    capabilities: ['code', 'reasoning', 'json'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_mistral_codestral',
    providerId: 'prov_mistral',
    providerType: 'mistral',
    modelName: 'codestral-latest',
    displayName: 'Codestral (Mistral Coding)',
    enabled: true,
    capabilities: ['code', 'debugging'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_nvidia_llama33',
    providerId: 'prov_nvidia',
    providerType: 'nvidia',
    modelName: 'meta/llama-3.3-70b-instruct',
    displayName: 'Llama 3.3 70B (NVIDIA NIM)',
    enabled: true,
    capabilities: ['code', 'reasoning'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_hf_qwen_coder',
    providerId: 'prov_huggingface',
    providerType: 'huggingface',
    modelName: 'Qwen/Qwen2.5-Coder-32B-Instruct',
    displayName: 'Qwen 2.5 Coder 32B (HF Router)',
    enabled: true,
    capabilities: ['code', 'debugging'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_freellmapi_auto',
    providerId: 'prov_freellmapi',
    providerType: 'freellmapi',
    modelName: 'auto',
    displayName: 'FreeLLMAPI Auto Router',
    enabled: true,
    capabilities: ['code', 'reasoning', 'json'],
    tier: 'standard',
    isDiscovered: true,
  },
  {
    id: 'mod_ollama_qwen',
    providerId: 'prov_ollama',
    providerType: 'ollama',
    modelName: 'qwen2.5-coder:7b',
    displayName: 'Qwen 2.5 Coder 7B (Local)',
    enabled: false,
    capabilities: ['code', 'local'],
    tier: 'local',
    isDiscovered: false,
  },
];

const DEFAULT_FALLBACK_CHAIN = [
  'mod_gemini_flash_lite',
  'mod_openrouter_free_deepseek',
  'mod_openrouter_free_llama',
  'mod_groq_llama33',
  'mod_cerebras_llama33',
  'mod_mistral_codestral',
  'mod_nvidia_llama33',
  'mod_hf_qwen_coder',
  'mod_freellmapi_auto',
];

const DEFAULT_ROUTING: RoutingPolicy[] = [
  {
    taskType: 'code_generation',
    label: 'Code Generation & App Builder',
    primaryModelId: 'mod_gemini_helium',
    fallbackModelIds: DEFAULT_FALLBACK_CHAIN,
  },
  {
    taskType: 'architecture',
    label: 'Architecture & Planning',
    primaryModelId: 'mod_gemini_helium',
    fallbackModelIds: DEFAULT_FALLBACK_CHAIN,
  },
  {
    taskType: 'debugging',
    label: 'Debugging & Auto-Repair',
    primaryModelId: 'mod_gemini_helium',
    fallbackModelIds: DEFAULT_FALLBACK_CHAIN,
  },
  {
    taskType: 'explanation',
    label: 'Code Explanation',
    primaryModelId: 'mod_gemini_flash_lite',
    fallbackModelIds: ['mod_gemini_helium', ...DEFAULT_FALLBACK_CHAIN.slice(1)],
  },
  {
    taskType: 'dependency_analysis',
    label: 'Dependency Analysis',
    primaryModelId: 'mod_gemini_flash_lite',
    fallbackModelIds: ['mod_gemini_helium', ...DEFAULT_FALLBACK_CHAIN.slice(1)],
  },
  {
    taskType: 'devops',
    label: 'DevOps & Deployment',
    primaryModelId: 'mod_gemini_helium',
    fallbackModelIds: DEFAULT_FALLBACK_CHAIN,
  },
];

function createEmptyState(): DevOSDatabaseState {
  return {
    schemaVersion: SCHEMA_VERSION,
    appliedMigrations: ['001_initial_devos_schema', '002_free_tier_providers', '003_freellmapi_provider'],
    projects: [],
    providers: structuredClone(DEFAULT_PROVIDERS),
    models: structuredClone(DEFAULT_MODELS),
    routingPolicies: structuredClone(DEFAULT_ROUTING),
    agentRuns: [],
    approvals: [],
    deployments: [],
    auditLog: [],
    buildHistory: [],
    lastTestResults: [],
  };
}

let cachedState: DevOSDatabaseState | null = null;

function ensureDataDir(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function runMigrations(state: DevOSDatabaseState): DevOSDatabaseState {
  if (!Array.isArray(state.appliedMigrations)) state.appliedMigrations = [];
  if (!state.appliedMigrations.includes('001_initial_devos_schema')) {
    state.schemaVersion = 1;
    state.appliedMigrations.push('001_initial_devos_schema');
  }
  if (!state.providers || state.providers.length === 0) {
    state.providers = structuredClone(DEFAULT_PROVIDERS);
  }
  if (!state.models || state.models.length === 0) {
    state.models = structuredClone(DEFAULT_MODELS);
  }
  if (!state.routingPolicies || state.routingPolicies.length === 0) {
    state.routingPolicies = structuredClone(DEFAULT_ROUTING);
  }

  // Migration 002: Merge free-tier internet providers & curated models non-destructively
  if (!state.appliedMigrations.includes('002_free_tier_providers')) {
    for (const dp of DEFAULT_PROVIDERS) {
      if (!state.providers.some((p) => p.id === dp.id)) {
        state.providers.push(structuredClone(dp));
      }
    }
    for (const dm of DEFAULT_MODELS) {
      if (!state.models.some((m) => m.id === dm.id)) {
        state.models.push(structuredClone(dm));
      }
    }
    for (const pol of state.routingPolicies) {
      for (const fid of DEFAULT_FALLBACK_CHAIN) {
        if (fid !== pol.primaryModelId && !pol.fallbackModelIds.includes(fid)) {
          pol.fallbackModelIds.push(fid);
        }
      }
    }
    state.schemaVersion = 2;
    state.appliedMigrations.push('002_free_tier_providers');
  }

  // Migration 003: Add FreeLLMAPI hosted HTTPS adapter
  if (!state.appliedMigrations.includes('003_freellmapi_provider')) {
    const fl = DEFAULT_PROVIDERS.find((p) => p.id === 'prov_freellmapi');
    if (fl && !state.providers.some((p) => p.id === fl.id)) {
      state.providers.push(structuredClone(fl));
    }
    const fm = DEFAULT_MODELS.find((m) => m.id === 'mod_freellmapi_auto');
    if (fm && !state.models.some((m) => m.id === fm.id)) {
      state.models.push(structuredClone(fm));
    }
    for (const pol of state.routingPolicies) {
      if (!pol.fallbackModelIds.includes('mod_freellmapi_auto')) {
        pol.fallbackModelIds.push('mod_freellmapi_auto');
      }
    }
    state.schemaVersion = SCHEMA_VERSION;
    state.appliedMigrations.push('003_freellmapi_provider');
  }

  if (!Array.isArray(state.agentRuns)) state.agentRuns = [];
  if (!Array.isArray(state.approvals)) state.approvals = [];
  if (!Array.isArray(state.deployments)) state.deployments = [];
  if (!Array.isArray(state.auditLog)) state.auditLog = [];
  if (!Array.isArray(state.buildHistory)) state.buildHistory = [];
  if (!Array.isArray(state.lastTestResults)) state.lastTestResults = [];
  return state;
}

export function loadDb(): DevOSDatabaseState {
  if (cachedState) return cachedState;
  ensureDataDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DevOSDatabaseState;
      cachedState = runMigrations(parsed);
      saveDb();
      return cachedState;
    } catch {
      const backupPath = `${DB_FILE}.bak.${Date.now()}`;
      try {
        fs.copyFileSync(DB_FILE, backupPath);
      } catch {
        // ignore backup error
      }
    }
  }
  cachedState = createEmptyState();
  saveDb();
  return cachedState;
}

export function saveDb(): void {
  if (!cachedState) return;
  ensureDataDir();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(cachedState, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function recordAudit(
  action: string,
  actor: 'user' | 'agent' | 'system',
  target: string,
  outcome: 'success' | 'blocked' | 'failed',
  detail?: string,
): AuditEntry {
  const db = loadDb();
  const entry: AuditEntry = {
    id: safeId('aud'),
    ts: new Date().toISOString(),
    action,
    actor,
    target,
    outcome,
    detail,
  };
  db.auditLog.unshift(entry);
  if (db.auditLog.length > 250) {
    db.auditLog = db.auditLog.slice(0, 250);
  }
  saveDb();
  return entry;
}
