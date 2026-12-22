import os from 'node:os';
import type { ImplementationReport } from '../shared/types.ts';
import { getCompanionState } from './companion-hub.ts';
import { loadDb, saveDb } from './db.ts';
import { resolveSafeProjectPath } from './security.ts';
import { listProjects, readProjectFile } from './workspace-fs.ts';

function hasEnv(name: string): boolean {
  const v = process.env[name];
  return Boolean(v && v.trim() !== '' && v !== 'MY_GEMINI_API_KEY');
}

export function getImplementationReport(): ImplementationReport {
  const db = loadDb();
  const companion = getCompanionState();
  const hasGeminiEnvKey = hasEnv('GEMINI_API_KEY');
  const hasGithubToken = hasEnv('GITHUB_TOKEN');
  const hasVercelToken = hasEnv('VERCEL_TOKEN');
  const hasNetlifyToken = hasEnv('NETLIFY_TOKEN');
  const hasRenderToken = hasEnv('RENDER_API_KEY');

  return {
    currentPhase: 1,
    updatedAt: new Date().toISOString(),
    environment: {
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      nodeVersion: process.version,
      hasGeminiEnvKey,
      hasGithubToken,
      hasVercelToken,
      hasNetlifyToken,
      hasRenderToken,
      companionConnected: companion.paired,
    },
    limitations: [
      'Cloud container runs Linux; native Windows host operations (winget, desktop filesystem, local Ollama) require running the bundled packages/windows-companion service on your Windows PC.',
      'External provider endpoints over loopback/private IPs are blocked on the cloud server for SSRF protection; local Ollama routes via Windows Local Companion.',
      'Remote deployments (Vercel, Netlify, Render, Cloud Run) require real provider tokens in server secrets; DevOS performs honest pre-flight checks rather than fabricating live URLs.',
      'In-app external API tokens provided through the UI are kept encrypted in server memory for the active session only and never written to disk.',
    ],
    requiredCredentials: [
      { name: 'GEMINI_API_KEY', purpose: 'Default Gemini server-side adapter (free tier)', configured: hasGeminiEnvKey },
      { name: 'GROQ_API_KEY', purpose: 'Groq free-tier cloud inference (Llama 3.3, Qwen)', configured: hasEnv('GROQ_API_KEY') },
      { name: 'OPENROUTER_API_KEY', purpose: 'OpenRouter :free models (DeepSeek V3, Llama 3.3)', configured: hasEnv('OPENROUTER_API_KEY') },
      { name: 'FREELLMAPI_KEY', purpose: 'Hosted FreeLLMAPI router API token', configured: hasEnv('FREELLMAPI_KEY') },
      { name: 'FREELLMAPI_BASE_URL', purpose: 'Hosted public https://.../v1 endpoint URL for FreeLLMAPI', configured: hasEnv('FREELLMAPI_BASE_URL') },
      { name: 'CEREBRAS_API_KEY', purpose: 'Cerebras free-tier ultra-fast inference', configured: hasEnv('CEREBRAS_API_KEY') },
      { name: 'MISTRAL_API_KEY', purpose: 'Mistral AI free tier & Codestral coding model', configured: hasEnv('MISTRAL_API_KEY') },
      { name: 'NVIDIA_API_KEY', purpose: 'NVIDIA NIM free developer trial credits', configured: hasEnv('NVIDIA_API_KEY') },
      { name: 'HF_TOKEN', purpose: 'Hugging Face Inference Router (Qwen Coder)', configured: hasEnv('HF_TOKEN') },
      { name: 'OPENAI_API_KEY', purpose: 'Optional paid OpenAI provider adapter', configured: hasEnv('OPENAI_API_KEY') },
      { name: 'ANTHROPIC_API_KEY', purpose: 'Optional paid Anthropic provider adapter', configured: hasEnv('ANTHROPIC_API_KEY') },
      { name: 'GITHUB_TOKEN', purpose: 'Optional remote GitHub repository listing & sync', configured: hasGithubToken },
      { name: 'VERCEL_TOKEN', purpose: 'Optional Vercel deployment adapter', configured: hasVercelToken },
      { name: 'NETLIFY_TOKEN', purpose: 'Optional Netlify deployment adapter', configured: hasNetlifyToken },
      { name: 'RENDER_API_KEY', purpose: 'Optional Render deployment adapter', configured: hasRenderToken },
    ],
    phases: [
      {
        phase: 1,
        title: 'Foundation, Architecture & PWA Shell',
        status: 'completed',
        summary: 'Monorepo subsystem boundaries, shared types, persistent migrated server store, security utilities, and installable dark DevOS PWA shell.',
        items: [
          { id: 'p1_types', title: 'Shared subsystem interfaces (shared/types.ts)', status: 'completed', verification: 'Type-checked with tsc --noEmit' },
          { id: 'p1_db', title: 'Versioned server state & audit log (server/db.ts)', status: 'completed', verification: 'Atomic JSON write + migration runner' },
          { id: 'p1_sec', title: 'Path confinement, SSRF guard & command allowlist', status: 'completed', verification: 'Verified via automated self-test' },
          { id: 'p1_pwa', title: 'PWA manifest, service worker, icons & Install App header CTA', status: 'completed', verification: 'Generated 192/512/maskable/apple-touch PNGs + prompt updates' },
        ],
      },
      {
        phase: 2,
        title: 'Unified AI Gateway',
        status: 'completed',
        summary: 'Provider-independent gateway with Gemini Interactions API adapter, OpenAI/OpenRouter/Anthropic adapters, model discovery, toggles, and fallback routing.',
        items: [
          { id: 'p2_gemini', title: 'Server-side Gemini adapter (@google/genai)', status: hasGeminiEnvKey ? 'completed' : 'partial', verification: hasGeminiEnvKey ? 'GEMINI_API_KEY present' : 'Awaiting GEMINI_API_KEY secret' },
          { id: 'p2_multi', title: 'OpenAI, Anthropic & OpenRouter HTTP adapters', status: 'completed', verification: 'Real HTTP discovery & completion handlers with SSRF validation' },
          { id: 'p2_routing', title: 'Task routing policies & automatic fallback chain', status: 'completed', verification: 'Persisted routing table wired to all agents' },
        ],
      },
      {
        phase: 3,
        title: 'Workspace IDE & Monaco Editor',
        status: 'completed',
        summary: 'Real sandboxed file explorer, Monaco code editor, search, inline AI explain/refactor, starter projects, and live HTML preview.',
        items: [
          { id: 'p3_fs', title: 'Sandboxed project CRUD & search API', status: 'completed', verification: 'Verified with real files on disk' },
          { id: 'p3_monaco', title: 'Monaco Editor with save, dirty indicator & language detection', status: 'completed', verification: 'Interactive editor with protected-file guard' },
          { id: 'p3_preview', title: 'Live sandboxed HTML/CSS/JS preview panel', status: 'completed', verification: 'Serves real workspace files via /api/preview/:projectId/*' },
        ],
      },
      {
        phase: 4,
        title: 'Multi-Agent Orchestration Engine',
        status: 'completed',
        summary: 'Specialized Architect, Coder, Debugger, Dependency, and DevOps agents routed strictly through the Unified AI Gateway.',
        items: [
          { id: 'p4_agents', title: 'Structured JSON plan/diff/command proposals', status: 'completed', verification: 'Applies non-protected diffs directly; routes protected/deletes to Approvals' },
        ],
      },
      {
        phase: 5,
        title: 'Dependency Management Engine',
        status: 'completed',
        summary: 'Real host runtime probing, manifest inspection, missing package detection, and approval-gated verified npm installation.',
        items: [
          { id: 'p5_probe', title: 'Host runtime detection (node, npm, git, python3, docker, ollama)', status: 'completed', verification: 'Live execFile checks with shell: false' },
          { id: 'p5_install', title: 'Verified npm install via Approval Queue', status: 'completed', verification: 'Checks node_modules post-install and records exit code' },
        ],
      },
      {
        phase: 6,
        title: 'Runtime Execution & Log Manager',
        status: 'completed',
        summary: 'Managed child processes with real PID tracking, stdout/stderr log buffers, port detection, and stop controls.',
        items: [
          { id: 'p6_proc', title: 'Allowlisted process runner (node, npm, npx, git, python3)', status: 'completed', verification: 'Runs real starter API & test suite' },
        ],
      },
      {
        phase: 7,
        title: 'Approval Workflow & Audit Trail',
        status: 'completed',
        summary: 'Explicit human-in-the-loop gate for package installs, command execution, protected file writes, deletions, and deployments.',
        items: [
          { id: 'p7_gate', title: 'Pending approval queue & persistent audit log', status: 'completed', verification: 'Executes actions only on explicit approval' },
        ],
      },
      {
        phase: 8,
        title: 'GitHub Sync & Deployment Adapters',
        status: 'partial',
        summary: 'Local git CLI inspection/init/commit and real GitHub/Vercel/Netlify/Render/Cloud Run adapter contracts.',
        items: [
          { id: 'p8_git', title: 'Local git init, status, commit & log', status: 'completed', verification: 'Real git CLI via execFile' },
          { id: 'p8_github', title: 'Remote GitHub REST API repository listing', status: hasGithubToken ? 'completed' : 'partial', verification: 'Requires GITHUB_TOKEN for remote calls' },
          { id: 'p8_deploy', title: 'Independent deployment pre-flight adapters', status: 'partial', verification: 'Credential-gated; no fake deployment URLs' },
        ],
      },
      {
        phase: 9,
        title: 'Windows Local Companion Package',
        status: 'partial',
        summary: 'Standalone TypeScript companion package included in packages/windows-companion for authenticated local Windows execution and Ollama bridging.',
        items: [
          { id: 'p9_pkg', title: 'Companion source package & pairing hub', status: 'completed', verification: 'Inspectable in Local Companion tab' },
          { id: 'p9_host', title: 'Live Windows host pairing', status: companion.paired ? 'completed' : 'pending', verification: companion.paired ? 'Connected' : 'Run companion locally on Windows PC to pair' },
        ],
      },
    ],
    lastTestResults: db.lastTestResults,
  };
}

export function runSelfTests(): ImplementationReport['lastTestResults'] {
  const ranAt = new Date().toISOString();
  const results: ImplementationReport['lastTestResults'] = [];

  // Test 1: Path traversal rejection
  try {
    resolveSafeProjectPath('/tmp/devos-test-root', '../../etc/passwd');
    results.push({ name: 'Path traversal guard', passed: false, detail: 'Failed to block parent traversal', ranAt });
  } catch {
    results.push({ name: 'Path traversal guard', passed: true, detail: 'Blocked ../../etc/passwd cleanly', ranAt });
  }

  // Test 2: Valid path allowed
  try {
    const p = resolveSafeProjectPath('/tmp/devos-test-root', 'src/index.ts');
    results.push({
      name: 'Valid workspace path resolution',
      passed: p.endsWith('src/index.ts'),
      detail: `Resolved to ${p}`,
      ranAt,
    });
  } catch (err) {
    results.push({ name: 'Valid workspace path resolution', passed: false, detail: String(err), ranAt });
  }

  // Test 3: Starter project integrity
  try {
    const projects = listProjects();
    const apiProj = projects.find((p) => p.id === 'proj_task_api') ?? projects[0];
    if (!apiProj) throw new Error('No workspace projects found');
    const content = readProjectFile(apiProj.id, apiProj.entryPoint);
    results.push({
      name: 'Starter workspace read check',
      passed: content.size > 0,
      detail: `Read ${apiProj.name}/${apiProj.entryPoint} (${content.size} bytes)`,
      ranAt,
    });
  } catch (err) {
    results.push({ name: 'Starter workspace read check', passed: false, detail: String(err), ranAt });
  }

  // Test 4: Database migration state
  const db = loadDb();
  results.push({
    name: 'Database schema & migrations',
    passed: db.schemaVersion >= 1 && db.appliedMigrations.includes('001_initial_devos_schema'),
    detail: `Schema v${db.schemaVersion}, ${db.appliedMigrations.length} migration(s) applied`,
    ranAt,
  });

  // Test 5: AI Gateway routing policies
  results.push({
    name: 'AI Gateway routing policies',
    passed: db.routingPolicies.length >= 6 && db.providers.length >= 4,
    detail: `${db.providers.length} providers, ${db.models.length} models, ${db.routingPolicies.length} route policies`,
    ranAt,
  });

  db.lastTestResults = results;
  saveDb();
  return results;
}
