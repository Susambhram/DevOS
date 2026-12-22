import { type ChildProcess, spawn } from 'node:child_process';
import type { RuntimeProcessInfo } from '../shared/types.ts';
import { recordAudit } from './db.ts';
import { assertAllowedCommand, safeId } from './security.ts';
import { getProject } from './workspace-fs.ts';

interface ManagedProcess {
  info: RuntimeProcessInfo;
  child?: ChildProcess;
}

const processes = new Map<string, ManagedProcess>();
const MAX_LOG_LINES = 300;

function pushLog(info: RuntimeProcessInfo, stream: 'stdout' | 'stderr' | 'system', chunk: string): void {
  const lines = chunk.replace(/\r\n/g, '\n').split('\n');
  const ts = new Date().toISOString();
  for (const line of lines) {
    if (!line.length) continue;
    info.logs.push({ ts, stream, text: line });
    const portMatch = line.match(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})/i);
    if (portMatch && !info.detectedPort) {
      info.detectedPort = Number(portMatch[1]);
      info.previewUrl = `http://127.0.0.1:${info.detectedPort}`;
    }
  }
  if (info.logs.length > MAX_LOG_LINES) {
    info.logs = info.logs.slice(-MAX_LOG_LINES);
  }
}

export function listProcesses(projectId?: string): RuntimeProcessInfo[] {
  const all = Array.from(processes.values()).map((p) => p.info);
  return projectId ? all.filter((p) => p.projectId === projectId) : all;
}

export function getProcess(processId: string): RuntimeProcessInfo | undefined {
  return processes.get(processId)?.info;
}

export function startProjectCommand(input: {
  projectId: string;
  label: string;
  command: string;
  args: string[];
}): RuntimeProcessInfo {
  const project = getProject(input.projectId);
  const { binary, args } = assertAllowedCommand(input.command, input.args);

  const id = safeId('proc');
  const info: RuntimeProcessInfo = {
    id,
    projectId: project.id,
    label: input.label || `${binary} ${args.join(' ')}`,
    command: binary,
    args,
    status: 'starting',
    startedAt: new Date().toISOString(),
    logs: [],
  };

  pushLog(info, 'system', `Spawning "${binary} ${args.join(' ')}" in ${project.name}`);

  const child = spawn(binary, args, {
    cwd: project.rootPath,
    shell: false,
    env: { ...process.env, FORCE_COLOR: '0' },
  });

  info.pid = child.pid;
  info.status = 'running';

  child.stdout.on('data', (chunk) => pushLog(info, 'stdout', chunk.toString()));
  child.stderr.on('data', (chunk) => pushLog(info, 'stderr', chunk.toString()));

  child.on('error', (err) => {
    info.status = 'failed';
    info.exitCode = -1;
    info.stoppedAt = new Date().toISOString();
    pushLog(info, 'stderr', `Process error: ${err.message}`);
    recordAudit('runtime.start', 'user', `${project.name}: ${binary}`, 'failed', err.message);
  });

  child.on('close', (code) => {
    info.exitCode = code;
    info.stoppedAt = new Date().toISOString();
    if (info.status === 'running' || info.status === 'starting') {
      info.status = code === 0 ? 'stopped' : 'failed';
    }
    pushLog(info, 'system', `Process exited with code ${code ?? 'null'}`);
  });

  processes.set(id, { info, child });
  recordAudit('runtime.start', 'user', `${project.name}: ${binary} ${args.join(' ')}`, 'success', `PID ${child.pid}`);
  return info;
}

export function stopProcess(processId: string): RuntimeProcessInfo {
  const managed = processes.get(processId);
  if (!managed) throw new Error('Process not found.');
  if (managed.child && !managed.child.killed && managed.info.status === 'running') {
    managed.child.kill('SIGTERM');
    managed.info.status = 'stopped';
    managed.info.stoppedAt = new Date().toISOString();
    pushLog(managed.info, 'system', 'Sent SIGTERM stop signal.');
    recordAudit('runtime.stop', 'user', managed.info.label, 'success', `PID ${managed.info.pid}`);
  }
  return managed.info;
}

export function clearStoppedProcesses(): void {
  for (const [id, managed] of processes.entries()) {
    if (managed.info.status !== 'running' && managed.info.status !== 'starting') {
      processes.delete(id);
    }
  }
}
