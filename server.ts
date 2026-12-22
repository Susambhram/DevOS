import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { applyProposedChange, listAgentRuns, runAgentTask } from './server/agent-engine.ts';
import { generateAndVerifyApp, listBuildHistory, verifyProjectWorkspace } from './server/app-builder.ts';
import {
  addCustomProvider,
  discoverProviderModels,
  listGatewayState,
  runGatewayCompletion,
  toggleModel,
  updateProviderSettings,
  updateRoutingPolicy,
} from './server/ai-gateway.ts';
import {
  createApprovalRequest,
  listApprovals,
  resolveApprovalRequest,
} from './server/approval-engine.ts';
import {
  acceptCompanionHeartbeat,
  getCompanionState,
  listCompanionPackageFiles,
  rotatePairingCode,
} from './server/companion-hub.ts';
import { loadDb } from './server/db.ts';
import { detectSystemRuntimes, inspectProjectDependencies } from './server/dependency-engine.ts';
import {
  listDeploymentAdapters,
  listDeployments,
  runDeploymentPreflight,
} from './server/deployment-adapters.ts';
import {
  commitLocalChanges,
  fetchGithubRepos,
  getGitStatusReport,
  initGitRepo,
  linkGithubRepo,
  setSessionGithubToken,
} from './server/github-adapter.ts';
import { getImplementationReport, runSelfTests } from './server/implementation-tracker.ts';
import {
  clearStoppedProcesses,
  getProcess,
  listProcesses,
  stopProcess,
} from './server/runtime-manager.ts';
import { resolveSafeProjectPath } from './server/security.ts';
import {
  createProject,
  deleteProjectFile,
  getProject,
  listProjectFiles,
  listProjects,
  readProjectFile,
  searchProjectFiles,
  seedStarterProjects,
  writeProjectFile,
} from './server/workspace-fs.ts';
import { extractZipReference, importGithubRepoReference } from './server/reference-importer.ts';
import { buildProjectZipBuffer } from './server/zip-export.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Initialize persisted store & starter workspaces
loadDb();
seedStarterProjects();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '16mb' }));

// Security headers for iframe-compatible DevOS shell
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function handleErr(res: Response, err: unknown, status = 400): void {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(status).json({ error: message });
}

// --- Health ---
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'devos-api', nodeVersion: process.version });
});

// --- Projects & Workspace Files ---
app.get('/api/projects', (_req, res) => {
  res.json({ projects: listProjects() });
});

app.post('/api/projects', (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(60),
      description: z.string().max(240).optional(),
      template: z.enum(['node-express-ts', 'react-vite', 'python-cli', 'blank']),
    });
    const parsed = schema.parse(req.body);
    const project = createProject(parsed);
    res.status(201).json({ project });
  } catch (err) {
    handleErr(res, err);
  }
});

app.get('/api/projects/:projectId/files', (req, res) => {
  try {
    res.json({ files: listProjectFiles(req.params.projectId) });
  } catch (err) {
    handleErr(res, err, 404);
  }
});

app.get('/api/projects/:projectId/file', (req, res) => {
  try {
    const rel = String(req.query.path || '');
    if (!rel) return res.status(400).json({ error: 'Query parameter "path" is required.' });
    res.json(readProjectFile(req.params.projectId, rel));
  } catch (err) {
    handleErr(res, err, 404);
  }
});

app.put('/api/projects/:projectId/file', (req, res) => {
  try {
    const schema = z.object({
      path: z.string().min(1).max(300),
      content: z.string().max(500_000),
    });
    const parsed = schema.parse(req.body);
    const result = writeProjectFile(req.params.projectId, parsed.path, parsed.content, 'user', false);
    res.json({ saved: true, ...result });
  } catch (err) {
    handleErr(res, err, 403);
  }
});

app.delete('/api/projects/:projectId/file', (req, res) => {
  try {
    const rel = String(req.query.path || '');
    if (!rel) return res.status(400).json({ error: 'Query parameter "path" is required.' });
    deleteProjectFile(req.params.projectId, rel, false);
    res.json({ deleted: true, path: rel });
  } catch (err) {
    handleErr(res, err, 403);
  }
});

app.get('/api/projects/:projectId/search', (req, res) => {
  try {
    const q = String(req.query.q || '');
    res.json({ matches: searchProjectFiles(req.params.projectId, q) });
  } catch (err) {
    handleErr(res, err);
  }
});

app.get('/api/projects/:projectId/export', (req, res) => {
  try {
    const { filename, buffer } = buildProjectZipBuffer(req.params.projectId);
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    handleErr(res, err, 404);
  }
});

// --- Reference Importers (ZIP Archives & GitHub Repositories) ---
const attachmentSchema = z.object({
  name: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  kind: z.enum(['image', 'pdf', 'text']),
  dataBase64: z.string().max(10_000_000).optional(),
  textContent: z.string().max(120_000).optional(),
});

app.post('/api/references/extract-zip', (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(1).max(180),
      dataBase64: z.string().min(1).max(15_000_000),
      importAsProject: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);
    const result = extractZipReference(parsed);
    res.json(result);
  } catch (err) {
    handleErr(res, err, 400);
  }
});

app.post('/api/references/import-github', async (req, res) => {
  try {
    const schema = z.object({
      repoUrl: z.string().min(3).max(300),
      importAsProject: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await importGithubRepoReference(parsed);
    res.json(result);
  } catch (err) {
    handleErr(res, err, 400);
  }
});

// Safe static preview serving for HTML/CSS/JS workspace apps
app.get('/api/preview/:projectId/*', (req: Request, res: Response) => {
  try {
    const project = getProject(req.params.projectId);
    const wildcard = (req.params as Record<string, string>)[0] || 'index.html';
    const full = resolveSafeProjectPath(project.rootPath, wildcard);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      return res.status(404).send('File not found in workspace.');
    }
    const ext = path.extname(full).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.txt': 'text/plain; charset=utf-8',
    };
    res.setHeader('Content-Type', mimeMap[ext] || 'text/plain; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'self' 'unsafe-inline' 'unsafe-eval' data:;");
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    handleErr(res, err, 403);
  }
});

// --- Unified AI Gateway ---
app.get('/api/gateway/state', (_req, res) => {
  res.json(listGatewayState());
});

app.post('/api/gateway/providers', (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(60),
      providerType: z.enum(['groq', 'openrouter', 'freellmapi', 'cerebras', 'mistral', 'nvidia', 'huggingface', 'openai', 'anthropic', 'ollama', 'custom']),
      baseUrl: z.string().max(300).optional(),
      sessionApiKey: z.string().max(400).optional(),
    });
    const parsed = schema.parse(req.body);
    const provider = addCustomProvider(parsed);
    res.status(201).json({ provider });
  } catch (err) {
    handleErr(res, err);
  }
});

app.patch('/api/gateway/providers/:providerId', (req, res) => {
  try {
    const schema = z.object({
      enabled: z.boolean().optional(),
      baseUrl: z.string().max(300).optional(),
      sessionApiKey: z.string().max(400).optional(),
    });
    const parsed = schema.parse(req.body);
    const provider = updateProviderSettings(req.params.providerId, parsed);
    res.json({ provider });
  } catch (err) {
    handleErr(res, err);
  }
});

app.post('/api/gateway/providers/:providerId/discover', async (req, res) => {
  try {
    const result = await discoverProviderModels(req.params.providerId);
    res.json(result);
  } catch (err) {
    handleErr(res, err, 502);
  }
});

app.patch('/api/gateway/models/:modelId', (req, res) => {
  try {
    const schema = z.object({ enabled: z.boolean() });
    const parsed = schema.parse(req.body);
    const model = toggleModel(req.params.modelId, parsed.enabled);
    res.json({ model });
  } catch (err) {
    handleErr(res, err);
  }
});

app.put('/api/gateway/routing', (req, res) => {
  try {
    const schema = z.object({
      taskType: z.enum(['code_generation', 'architecture', 'debugging', 'explanation', 'dependency_analysis', 'devops']),
      primaryModelId: z.string().min(1),
      fallbackModelIds: z.array(z.string()),
    });
    const parsed = schema.parse(req.body);
    const policy = updateRoutingPolicy(parsed.taskType, parsed.primaryModelId, parsed.fallbackModelIds);
    res.json({ policy });
  } catch (err) {
    handleErr(res, err);
  }
});

app.post('/api/gateway/complete', async (req, res) => {
  try {
    const schema = z.object({
      taskType: z.enum(['code_generation', 'architecture', 'debugging', 'explanation', 'dependency_analysis', 'devops']),
      prompt: z.string().min(1).max(20000),
      systemInstruction: z.string().max(4000).optional(),
      modelIdOverride: z.string().optional(),
      attachments: z.array(attachmentSchema).max(10).optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await runGatewayCompletion(parsed);
    res.json(result);
  } catch (err) {
    handleErr(res, err, 502);
  }
});

// --- App Builder & Automated Verifier ---
app.get('/api/builder/history', (_req, res) => {
  res.json({ builds: listBuildHistory() });
});

app.post('/api/builder/generate', async (req, res) => {
  try {
    const schema = z.object({
      prompt: z.string().min(5).max(8000),
      template: z.enum(['web-app', 'node-api']),
      projectName: z.string().max(50).optional(),
      existingProjectId: z.string().max(120).optional(),
      modelIdOverride: z.string().optional(),
      attachments: z.array(attachmentSchema).max(10).optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await generateAndVerifyApp(parsed);
    res.status(201).json({ result });
  } catch (err) {
    handleErr(res, err, 502);
  }
});

app.post('/api/builder/verify/:projectId', async (req, res) => {
  try {
    const checks = await verifyProjectWorkspace(req.params.projectId);
    res.json({
      projectId: req.params.projectId,
      checks,
      allPassed: checks.length > 0 && checks.every((c) => c.passed),
    });
  } catch (err) {
    handleErr(res, err, 404);
  }
});

// --- Multi-Agent Orchestration ---
app.get('/api/agents/runs', (req, res) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  res.json({ runs: listAgentRuns(projectId) });
});

app.post('/api/agents/run', async (req, res) => {
  try {
    const schema = z.object({
      projectId: z.string().min(1),
      agentRole: z.enum(['architect', 'coder', 'debugger', 'dependency', 'devops']),
      prompt: z.string().min(3).max(8000),
      activeFilePath: z.string().optional(),
      runtimeLogs: z.string().optional(),
      modelIdOverride: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const run = await runAgentTask(parsed);
    res.json({ run });
  } catch (err) {
    handleErr(res, err, 500);
  }
});

app.post('/api/agents/runs/:runId/apply', (req, res) => {
  try {
    const schema = z.object({ filePath: z.string().min(1) });
    const parsed = schema.parse(req.body);
    const run = applyProposedChange(req.params.runId, parsed.filePath);
    res.json({ run });
  } catch (err) {
    handleErr(res, err, 403);
  }
});

// --- Dependencies & Runtimes ---
app.get('/api/system/runtimes', async (_req, res) => {
  const runtimes = await detectSystemRuntimes();
  res.json({ runtimes });
});

app.get('/api/projects/:projectId/dependencies', (req, res) => {
  try {
    res.json(inspectProjectDependencies(req.params.projectId));
  } catch (err) {
    handleErr(res, err, 404);
  }
});

// --- Runtime Processes ---
app.get('/api/runtime/processes', (req, res) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  res.json({ processes: listProcesses(projectId) });
});

app.get('/api/runtime/processes/:processId', (req, res) => {
  const proc = getProcess(req.params.processId);
  if (!proc) return res.status(404).json({ error: 'Process not found.' });
  res.json({ process: proc });
});

app.post('/api/runtime/processes/:processId/stop', (req, res) => {
  try {
    res.json({ process: stopProcess(req.params.processId) });
  } catch (err) {
    handleErr(res, err, 404);
  }
});

app.post('/api/runtime/clear-stopped', (_req, res) => {
  clearStoppedProcesses();
  res.json({ cleared: true });
});

// --- Approval Queue & Audit ---
app.get('/api/approvals', (req, res) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  res.json({ approvals: listApprovals(projectId) });
});

app.post('/api/approvals', (req, res) => {
  try {
    const schema = z.object({
      projectId: z.string().min(1),
      category: z.enum([
        'dependency_install',
        'command_execution',
        'protected_file_write',
        'file_delete',
        'github_push',
        'deployment',
      ]),
      risk: z.enum(['low', 'medium', 'high']),
      title: z.string().min(2).max(120),
      description: z.string().max(600),
      commandPreview: z.string().max(400).optional(),
      filePath: z.string().max(300).optional(),
      payload: z.record(z.string(), z.unknown()),
    });
    const parsed = schema.parse(req.body);
    const approval = createApprovalRequest(parsed);
    res.status(201).json({ approval });
  } catch (err) {
    handleErr(res, err);
  }
});

app.post('/api/approvals/:approvalId/resolve', async (req, res) => {
  try {
    const schema = z.object({ decision: z.enum(['approve', 'reject']) });
    const parsed = schema.parse(req.body);
    const approval = await resolveApprovalRequest(req.params.approvalId, parsed.decision);
    res.json({ approval });
  } catch (err) {
    handleErr(res, err);
  }
});

app.get('/api/audit', (_req, res) => {
  res.json({ entries: loadDb().auditLog.slice(0, 80) });
});

// --- Git & GitHub ---
app.get('/api/projects/:projectId/git', async (req, res) => {
  try {
    res.json(await getGitStatusReport(req.params.projectId));
  } catch (err) {
    handleErr(res, err);
  }
});

app.post('/api/projects/:projectId/git/init', async (req, res) => {
  try {
    res.json(await initGitRepo(req.params.projectId));
  } catch (err) {
    handleErr(res, err);
  }
});

app.post('/api/projects/:projectId/git/commit', async (req, res) => {
  try {
    const schema = z.object({ message: z.string().min(1).max(200) });
    const parsed = schema.parse(req.body);
    res.json(await commitLocalChanges(req.params.projectId, parsed.message));
  } catch (err) {
    handleErr(res, err);
  }
});

app.post('/api/github/session-token', (req, res) => {
  try {
    const schema = z.object({ token: z.string().min(10).max(300) });
    const parsed = schema.parse(req.body);
    setSessionGithubToken(parsed.token);
    res.json({ configured: true });
  } catch (err) {
    handleErr(res, err);
  }
});

app.get('/api/github/repos', async (_req, res) => {
  try {
    res.json(await fetchGithubRepos());
  } catch (err) {
    handleErr(res, err, 502);
  }
});

app.post('/api/projects/:projectId/git/link', (req, res) => {
  try {
    const schema = z.object({ fullName: z.string().min(3).max(160) });
    const parsed = schema.parse(req.body);
    linkGithubRepo(req.params.projectId, parsed.fullName);
    res.json({ linked: true, fullName: parsed.fullName });
  } catch (err) {
    handleErr(res, err);
  }
});

// --- Deployment Adapters ---
app.get('/api/deployments/adapters', (_req, res) => {
  res.json({ adapters: listDeploymentAdapters() });
});

app.get('/api/deployments', (req, res) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  res.json({ deployments: listDeployments(projectId) });
});

app.post('/api/deployments/preflight', async (req, res) => {
  try {
    const schema = z.object({
      projectId: z.string().min(1),
      providerId: z.enum(['vercel', 'netlify', 'render', 'cloud-run']),
    });
    const parsed = schema.parse(req.body);
    const deployment = await runDeploymentPreflight(parsed.projectId, parsed.providerId);
    res.json({ deployment });
  } catch (err) {
    handleErr(res, err);
  }
});

// --- Windows Local Companion ---
app.get('/api/companion/state', (_req, res) => {
  res.json({
    state: getCompanionState(),
    packageFiles: listCompanionPackageFiles(),
  });
});

app.post('/api/companion/rotate-code', (_req, res) => {
  res.json({ state: rotatePairingCode() });
});

app.post('/api/companion/heartbeat', (req, res) => {
  try {
    const schema = z.object({
      pairingCode: z.string().min(4).max(120),
      hostPlatform: z.string().max(120),
      allowedDirectories: z.array(z.string().max(300)),
      detectedRuntimes: z.array(
        z.object({
          name: z.string(),
          binary: z.string(),
          installed: z.boolean(),
          version: z.string().optional(),
        }),
      ),
    });
    const parsed = schema.parse(req.body);
    res.json({ state: acceptCompanionHeartbeat(parsed) });
  } catch (err) {
    handleErr(res, err, 401);
  }
});

// --- Implementation Tracker & Self-Tests ---
app.get('/api/tracker', (_req, res) => {
  res.json(getImplementationReport());
});

app.post('/api/tracker/run-tests', (_req, res) => {
  const results = runSelfTests();
  res.json({ results, report: getImplementationReport() });
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (!isProduction) {
    const enableHmr = process.env.ENABLE_HMR === 'true';
    if (!enableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const styleSheets = new Map();
export function updateStyle(id, content) {
  let style = styleSheets.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    styleSheets.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = styleSheets.get(id);
  if (style) {
    document.head.removeChild(style);
    styleSheets.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url + (url.includes('?') ? '&' : '?') + queryToInject;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? undefined : false,
        ws: enableHmr ? undefined : false,
        watch: enableHmr ? {} : null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DevOS server running on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`);
  });
}

void startServer();
