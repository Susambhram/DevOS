import type { ApprovalCategory, ApprovalRequest, ApprovalRisk } from '../shared/types.ts';
import { loadDb, recordAudit, saveDb } from './db.ts';
import { runVerifiedNpmInstall } from './dependency-engine.ts';
import { runDeploymentPreflight } from './deployment-adapters.ts';
import { startProjectCommand } from './runtime-manager.ts';
import { safeId } from './security.ts';
import { deleteProjectFile, writeProjectFile } from './workspace-fs.ts';

export function listApprovals(projectId?: string): ApprovalRequest[] {
  const all = loadDb().approvals;
  return projectId ? all.filter((a) => a.projectId === projectId) : all;
}

export function createApprovalRequest(input: {
  projectId: string;
  category: ApprovalCategory;
  risk: ApprovalRisk;
  title: string;
  description: string;
  commandPreview?: string;
  filePath?: string;
  payload: Record<string, unknown>;
}): ApprovalRequest {
  const req: ApprovalRequest = {
    id: safeId('apr'),
    projectId: input.projectId,
    category: input.category,
    risk: input.risk,
    title: input.title,
    description: input.description,
    commandPreview: input.commandPreview,
    filePath: input.filePath,
    payload: input.payload,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  const db = loadDb();
  db.approvals.unshift(req);
  saveDb();
  recordAudit('approval.requested', 'system', req.title, 'blocked', `Risk: ${req.risk}`);
  return req;
}

export async function resolveApprovalRequest(
  approvalId: string,
  decision: 'approve' | 'reject',
): Promise<ApprovalRequest> {
  const db = loadDb();
  const req = db.approvals.find((a) => a.id === approvalId);
  if (!req) throw new Error('Approval request not found.');
  if (req.status !== 'pending') {
    throw new Error(`Approval request is already ${req.status}.`);
  }

  req.resolvedAt = new Date().toISOString();

  if (decision === 'reject') {
    req.status = 'rejected';
    req.executionOutput = 'Rejected by user. No changes were executed.';
    saveDb();
    recordAudit('approval.rejected', 'user', req.title, 'blocked');
    return req;
  }

  req.status = 'approved';
  saveDb();

  try {
    if (req.category === 'dependency_install') {
      const pkgs = Array.isArray(req.payload.packages) ? (req.payload.packages as string[]) : [];
      const isDev = Boolean(req.payload.isDev);
      const res = await runVerifiedNpmInstall(req.projectId, pkgs, isDev);
      req.status = res.success ? 'executed' : 'failed';
      req.executionOutput = `Exit code: ${res.exitCode}\n${res.output}`.trim();
    } else if (req.category === 'command_execution') {
      const command = String(req.payload.command || '');
      const args = Array.isArray(req.payload.args) ? (req.payload.args as string[]) : [];
      const proc = startProjectCommand({
        projectId: req.projectId,
        label: req.title,
        command,
        args,
      });
      req.status = 'executed';
      req.executionOutput = `Started process ${proc.id} (PID ${proc.pid ?? 'pending'}). Monitor output in Runtime & Logs.`;
    } else if (req.category === 'protected_file_write') {
      const filePath = String(req.payload.filePath || req.filePath || '');
      const content = String(req.payload.content ?? '');
      writeProjectFile(req.projectId, filePath, content, 'user', true);
      req.status = 'executed';
      req.executionOutput = `Successfully updated protected file "${filePath}".`;
    } else if (req.category === 'file_delete') {
      const filePath = String(req.payload.filePath || req.filePath || '');
      deleteProjectFile(req.projectId, filePath, true);
      req.status = 'executed';
      req.executionOutput = `Deleted "${filePath}".`;
    } else if (req.category === 'deployment') {
      const providerId = String(req.payload.providerId || 'vercel') as 'vercel' | 'netlify' | 'render' | 'cloud-run';
      const dep = await runDeploymentPreflight(req.projectId, providerId);
      req.status = dep.status === 'preflight_passed' ? 'executed' : 'failed';
      req.executionOutput = dep.message;
    } else {
      req.status = 'executed';
      req.executionOutput = 'Approved.';
    }
  } catch (err) {
    req.status = 'failed';
    req.executionOutput = err instanceof Error ? err.message : String(err);
  }

  saveDb();
  recordAudit('approval.resolved', 'user', req.title, req.status === 'executed' ? 'success' : 'failed', req.executionOutput?.slice(0, 140));
  return req;
}
