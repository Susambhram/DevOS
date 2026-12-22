import type { AgentRole, AgentTaskRun, ApprovalRisk, ProposedFileChange, TaskRouteType } from '../shared/types.ts';
import { runGatewayCompletion } from './ai-gateway.ts';
import { loadDb, recordAudit, saveDb } from './db.ts';
import { isProtectedFile, safeId } from './security.ts';
import { buildProjectContextSnippet, getProject, readProjectFile, writeProjectFile } from './workspace-fs.ts';

const ROLE_TO_ROUTE: Record<AgentRole, TaskRouteType> = {
  architect: 'architecture',
  coder: 'code_generation',
  debugger: 'debugging',
  dependency: 'dependency_analysis',
  devops: 'devops',
};

const ROLE_SYSTEM_PROMPTS: Record<AgentRole, string> = {
  architect:
    'You are the DevOS Architect Agent. Analyze the project context and produce a concrete, phased implementation plan with clear file responsibilities and risk notes. Return strict JSON matching the schema.',
  coder:
    'You are the DevOS Coder Agent. Produce complete, runnable code changes (full file contents, no placeholders or ellipsis) tailored to the active workspace files. Return strict JSON matching the schema.',
  debugger:
    'You are the DevOS Debugger Agent. Diagnose errors from runtime logs and source files, explain the root cause clearly, and propose exact file patches and verification commands. Return strict JSON matching the schema.',
  dependency:
    'You are the DevOS Dependency Agent. Audit the project manifest, identify missing or useful dependencies, and propose safe npm install commands (binary: "npm", args: ["install", ...]). Return strict JSON matching the schema.',
  devops:
    'You are the DevOS DevOps Agent. Generate production-ready deployment configs (Dockerfile, healthchecks, README deployment instructions) tailored to the workspace runtime. Return strict JSON matching the schema.',
};

const AGENT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Concise engineering summary of the analysis or changes.' },
    planSteps: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ordered, concrete implementation or verification steps.',
    },
    proposedChanges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative workspace path.' },
          action: { type: 'string', description: 'create, modify, or delete' },
          content: { type: 'string', description: 'Complete file content when creating or modifying.' },
          reason: { type: 'string', description: 'Why this change is needed.' },
        },
        required: ['path', 'action', 'content', 'reason'],
      },
    },
    proposedCommands: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Allowed binary: node, npm, npx, git, or python3' },
          args: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string' },
          risk: { type: 'string', description: 'low, medium, or high' },
        },
        required: ['command', 'args', 'reason', 'risk'],
      },
    },
  },
  required: ['summary', 'planSteps', 'proposedChanges', 'proposedCommands'],
};

function parseStructuredAgentOutput(raw: string): {
  summary: string;
  planSteps: string[];
  proposedChanges: Array<{ path: string; action: 'create' | 'modify' | 'delete'; content: string; reason: string }>;
  proposedCommands: Array<{ command: string; args: string[]; reason: string; risk: ApprovalRisk }>;
} {
  const trimmed = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
  const parsed = JSON.parse(trimmed) as {
    summary?: string;
    planSteps?: string[];
    proposedChanges?: Array<{ path: string; action?: string; content?: string; reason?: string }>;
    proposedCommands?: Array<{ command: string; args?: string[]; reason?: string; risk?: string }>;
  };

  return {
    summary: parsed.summary || 'Agent completed task.',
    planSteps: Array.isArray(parsed.planSteps) ? parsed.planSteps : [],
    proposedChanges: Array.isArray(parsed.proposedChanges)
      ? parsed.proposedChanges
          .filter((c) => c && typeof c.path === 'string')
          .map((c) => ({
            path: c.path.replace(/^\/+/, ''),
            action: c.action === 'create' || c.action === 'delete' ? c.action : 'modify',
            content: typeof c.content === 'string' ? c.content : '',
            reason: c.reason || '',
          }))
      : [],
    proposedCommands: Array.isArray(parsed.proposedCommands)
      ? parsed.proposedCommands
          .filter((cmd) => cmd && typeof cmd.command === 'string')
          .map((cmd) => ({
            command: cmd.command,
            args: Array.isArray(cmd.args) ? cmd.args.map(String) : [],
            reason: cmd.reason || '',
            risk: cmd.risk === 'high' || cmd.risk === 'medium' ? cmd.risk : 'low',
          }))
      : [],
  };
}

export async function runAgentTask(input: {
  projectId: string;
  agentRole: AgentRole;
  prompt: string;
  activeFilePath?: string;
  runtimeLogs?: string;
  modelIdOverride?: string;
}): Promise<AgentTaskRun> {
  const project = getProject(input.projectId);
  const contextSnippet = buildProjectContextSnippet(project.id);
  let activeFileBlock = '';
  if (input.activeFilePath) {
    try {
      const f = readProjectFile(project.id, input.activeFilePath);
      activeFileBlock = `\nActive editor file (${f.path}):\n${f.content.slice(0, 6000)}\n`;
    } catch {
      // ignore unreadable active file
    }
  }
  const logsBlock = input.runtimeLogs ? `\nRecent runtime logs:\n${input.runtimeLogs.slice(-3000)}\n` : '';

  const run: AgentTaskRun = {
    id: safeId('run'),
    projectId: project.id,
    agentRole: input.agentRole,
    prompt: input.prompt,
    status: 'running',
    summary: '',
    planSteps: [],
    proposedChanges: [],
    proposedCommands: [],
    createdAt: new Date().toISOString(),
  };

  const db = loadDb();
  db.agentRuns.unshift(run);
  saveDb();

  try {
    const gatewayResp = await runGatewayCompletion({
      taskType: ROLE_TO_ROUTE[input.agentRole],
      modelIdOverride: input.modelIdOverride,
      systemInstruction: ROLE_SYSTEM_PROMPTS[input.agentRole],
      prompt: `User task:\n${input.prompt}\n\nWorkspace context:\n${contextSnippet}${activeFileBlock}${logsBlock}`,
      jsonSchema: AGENT_RESPONSE_SCHEMA,
    });

    const parsed = parseStructuredAgentOutput(gatewayResp.text);
    run.summary = parsed.summary;
    run.planSteps = parsed.planSteps;
    run.proposedChanges = parsed.proposedChanges.map((change): ProposedFileChange => ({
      ...change,
      requiresApproval:
        change.action === 'delete' || isProtectedFile(change.path, project.protectedFiles),
      applied: false,
    }));
    run.proposedCommands = parsed.proposedCommands;
    run.modelUsed = gatewayResp.modelUsed;
    run.providerUsed = gatewayResp.providerUsed;
    run.latencyMs = gatewayResp.latencyMs;
    run.status = 'completed';
    run.completedAt = new Date().toISOString();
    saveDb();
    recordAudit('agent.run', 'agent', `${input.agentRole} on ${project.name}`, 'success', `Model: ${gatewayResp.modelUsed}`);
    return run;
  } catch (err) {
    run.status = 'failed';
    run.error = err instanceof Error ? err.message : String(err);
    run.completedAt = new Date().toISOString();
    saveDb();
    recordAudit('agent.run', 'agent', `${input.agentRole} on ${project.name}`, 'failed', run.error);
    return run;
  }
}

export function listAgentRuns(projectId?: string): AgentTaskRun[] {
  const runs = loadDb().agentRuns;
  return projectId ? runs.filter((r) => r.projectId === projectId) : runs;
}

export function applyProposedChange(runId: string, filePath: string): AgentTaskRun {
  const db = loadDb();
  const run = db.agentRuns.find((r) => r.id === runId);
  if (!run) throw new Error('Agent run not found.');
  const change = run.proposedChanges.find((c) => c.path === filePath);
  if (!change) throw new Error('Proposed file change not found.');
  if (change.requiresApproval) {
    throw new Error('This file change modifies a protected file or deletes data. Route it through the Approval Queue.');
  }
  writeProjectFile(run.projectId, change.path, change.content, 'agent', false);
  change.applied = true;
  saveDb();
  return run;
}
