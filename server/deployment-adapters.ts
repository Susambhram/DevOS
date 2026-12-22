import fs from 'node:fs';
import path from 'node:path';
import type { DeploymentAdapterStatus, DeploymentProviderId, DeploymentRecord } from '../shared/types.ts';
import { loadDb, recordAudit, saveDb } from './db.ts';
import { safeId } from './security.ts';
import { getProject } from './workspace-fs.ts';

function hasEnv(name: string): boolean {
  return Boolean(process.env[name] && process.env[name]!.trim().length > 0);
}

export function listDeploymentAdapters(): DeploymentAdapterStatus[] {
  return [
    {
      id: 'vercel',
      name: 'Vercel',
      description: 'Serverless and static frontend deployments connected via Vercel REST API.',
      envVarName: 'VERCEL_TOKEN',
      configured: hasEnv('VERCEL_TOKEN'),
      apiReachable: hasEnv('VERCEL_TOKEN'),
      supportedRuntimes: ['static', 'node'],
      requiredFiles: ['package.json'],
      limitations: ['Requires VERCEL_TOKEN in server environment secrets to trigger remote deployments.'],
      lastCheckMessage: hasEnv('VERCEL_TOKEN') ? 'VERCEL_TOKEN present in server environment.' : 'Awaiting VERCEL_TOKEN secret.',
    },
    {
      id: 'netlify',
      name: 'Netlify',
      description: 'Static sites and edge functions via Netlify API.',
      envVarName: 'NETLIFY_TOKEN',
      configured: hasEnv('NETLIFY_TOKEN'),
      apiReachable: hasEnv('NETLIFY_TOKEN'),
      supportedRuntimes: ['static'],
      requiredFiles: ['index.html'],
      limitations: ['Long-running Express servers require serverless adapters or Cloud Run/Render.'],
      lastCheckMessage: hasEnv('NETLIFY_TOKEN') ? 'NETLIFY_TOKEN present in server environment.' : 'Awaiting NETLIFY_TOKEN secret.',
    },
    {
      id: 'render',
      name: 'Render',
      description: 'Managed Node.js and Python web services with persistent container builds.',
      envVarName: 'RENDER_API_KEY',
      configured: hasEnv('RENDER_API_KEY'),
      apiReachable: hasEnv('RENDER_API_KEY'),
      supportedRuntimes: ['node', 'python', 'static'],
      requiredFiles: ['package.json'],
      limitations: ['Requires RENDER_API_KEY and a linked GitHub repository URL for automated service builds.'],
      lastCheckMessage: hasEnv('RENDER_API_KEY') ? 'RENDER_API_KEY present in server environment.' : 'Awaiting RENDER_API_KEY secret.',
    },
    {
      id: 'cloud-run',
      name: 'Google Cloud Run',
      description: 'Containerized full-stack services built from a workspace Dockerfile.',
      envVarName: 'GOOGLE_CLOUD_PROJECT',
      configured: hasEnv('GOOGLE_CLOUD_PROJECT'),
      apiReachable: false,
      supportedRuntimes: ['node', 'python', 'static'],
      requiredFiles: ['Dockerfile'],
      limitations: ['Direct Cloud Run pushes require gcloud CLI + authenticated GCP IAM credentials outside the browser sandbox.'],
      lastCheckMessage: 'Use the AI Studio Publish action for this platform app, or export the generated Dockerfile for Cloud Run.',
    },
  ];
}

export function listDeployments(projectId?: string): DeploymentRecord[] {
  const all = loadDb().deployments;
  return projectId ? all.filter((d) => d.projectId === projectId) : all;
}

export async function runDeploymentPreflight(
  projectId: string,
  providerId: DeploymentProviderId,
): Promise<DeploymentRecord> {
  const project = getProject(projectId);
  const adapter = listDeploymentAdapters().find((a) => a.id === providerId);
  if (!adapter) throw new Error(`Deployment adapter "${providerId}" not found.`);

  const checks: DeploymentRecord['checks'] = [];

  for (const reqFile of adapter.requiredFiles) {
    const exists = fs.existsSync(path.join(project.rootPath, reqFile));
    checks.push({
      name: `Required file: ${reqFile}`,
      passed: exists,
      detail: exists ? 'Found in workspace root.' : `Missing ${reqFile} — use DevOps Agent to generate it.`,
    });
  }

  const runtimeSupported = adapter.supportedRuntimes.includes(project.runtime);
  checks.push({
    name: `Runtime compatibility (${project.runtime})`,
    passed: runtimeSupported,
    detail: runtimeSupported
      ? `${adapter.name} supports ${project.runtime} workspaces.`
      : `${adapter.name} supports: ${adapter.supportedRuntimes.join(', ')}.`,
  });

  checks.push({
    name: `Credential check (${adapter.envVarName})`,
    passed: adapter.configured,
    detail: adapter.configured
      ? `${adapter.envVarName} is configured on the server.`
      : `${adapter.envVarName} is not set. Add it in server secrets before deploying.`,
  });

  const filesOk = checks.slice(0, -1).every((c) => c.passed);
  const status: DeploymentRecord['status'] = !filesOk
    ? 'preflight_failed'
    : !adapter.configured
      ? 'blocked_credentials'
      : 'preflight_passed';

  const message =
    status === 'preflight_passed'
      ? `Pre-flight checks passed for ${adapter.name}. Ready to execute deployment when triggered with live provider API access.`
      : status === 'blocked_credentials'
        ? `Workspace is ready for ${adapter.name}, but deployment is blocked until ${adapter.envVarName} is configured. No URL was fabricated.`
        : `Pre-flight checks failed for ${adapter.name}. Resolve the failing workspace checks above first.`;

  const record: DeploymentRecord = {
    id: safeId('dep'),
    projectId: project.id,
    providerId,
    status,
    checks,
    message,
    createdAt: new Date().toISOString(),
  };

  const db = loadDb();
  db.deployments.unshift(record);
  saveDb();
  recordAudit('deploy.preflight', 'user', `${project.name} -> ${adapter.name}`, status === 'preflight_passed' ? 'success' : 'blocked', message);
  return record;
}
