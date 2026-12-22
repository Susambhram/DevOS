import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DependencyItem, ProjectDependencyReport, SystemRuntimeInfo } from '../shared/types.ts';
import { recordAudit } from './db.ts';
import { getProject } from './workspace-fs.ts';

const execFileAsync = promisify(execFile);

async function probeBinary(name: string, binary: string, args: string[]): Promise<SystemRuntimeInfo> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, { timeout: 4000 });
    const text = (stdout || stderr).trim().split('\n')[0];
    return { name, binary, installed: true, version: text };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return {
      name,
      binary,
      installed: false,
      error: code === 'ENOENT' ? 'Not installed on host PATH' : (err instanceof Error ? err.message : 'Unavailable'),
    };
  }
}

export async function detectSystemRuntimes(): Promise<SystemRuntimeInfo[]> {
  return Promise.all([
    probeBinary('Node.js', 'node', ['-v']),
    probeBinary('npm', 'npm', ['-v']),
    probeBinary('Git', 'git', ['--version']),
    probeBinary('Python 3', 'python3', ['--version']),
    probeBinary('Docker', 'docker', ['--version']),
    probeBinary('Ollama', 'ollama', ['--version']),
  ]);
}

function readInstalledNodePackageVersion(projectRoot: string, pkgName: string): string | undefined {
  try {
    const pkgJsonPath = path.join(projectRoot, 'node_modules', pkgName, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) return undefined;
    const raw = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as { version?: string };
    return raw.version;
  } catch {
    return undefined;
  }
}

export function inspectProjectDependencies(projectId: string): ProjectDependencyReport {
  const project = getProject(projectId);
  const pkgJsonPath = path.join(project.rootPath, 'package.json');
  const reqTxtPath = path.join(project.rootPath, 'requirements.txt');
  const items: DependencyItem[] = [];

  if (fs.existsSync(pkgJsonPath)) {
    const hasNodeModules = fs.existsSync(path.join(project.rootPath, 'node_modules'));
    const parsed = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    for (const [name, spec] of Object.entries(parsed.dependencies ?? {})) {
      const installedVersion = readInstalledNodePackageVersion(project.rootPath, name);
      items.push({
        name,
        versionSpec: spec,
        section: 'dependencies',
        installed: Boolean(installedVersion),
        installedVersion,
      });
    }
    for (const [name, spec] of Object.entries(parsed.devDependencies ?? {})) {
      const installedVersion = readInstalledNodePackageVersion(project.rootPath, name);
      items.push({
        name,
        versionSpec: spec,
        section: 'devDependencies',
        installed: Boolean(installedVersion),
        installedVersion,
      });
    }

    return {
      projectId,
      manager: 'npm',
      manifestPath: 'package.json',
      items,
      missingCount: items.filter((i) => !i.installed).length,
      hasNodeModules,
      checkedAt: new Date().toISOString(),
    };
  }

  if (fs.existsSync(reqTxtPath)) {
    const lines = fs
      .readFileSync(reqTxtPath, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    for (const line of lines) {
      const [name, spec] = line.split(/==|>=|<=|~=|!=/);
      items.push({
        name: name.trim(),
        versionSpec: spec ? line.slice(name.length).trim() : 'latest',
        section: 'python',
        installed: false,
      });
    }
    return {
      projectId,
      manager: 'pip',
      manifestPath: 'requirements.txt',
      items,
      missingCount: items.length,
      hasNodeModules: false,
      checkedAt: new Date().toISOString(),
    };
  }

  return {
    projectId,
    manager: 'none',
    items: [],
    missingCount: 0,
    hasNodeModules: false,
    checkedAt: new Date().toISOString(),
  };
}

export async function runVerifiedNpmInstall(
  projectId: string,
  packages: string[],
  isDev = false,
): Promise<{ success: boolean; exitCode: number | null; output: string; report: ProjectDependencyReport }> {
  const project = getProject(projectId);
  const pkgJsonPath = path.join(project.rootPath, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    throw new Error('No package.json found in this project workspace.');
  }

  // Validate package specifiers strictly (no shell metacharacters or flags)
  const safePackages = packages
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p.startsWith('-') || !/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(@[a-z0-9.^~*-]+)?$/i.test(p)) {
        throw new Error(`Invalid package specifier: "${p}"`);
      }
      return p;
    });

  const args = ['install', '--no-audit', '--no-fund'];
  if (safePackages.length > 0) {
    if (isDev) args.push('--save-dev');
    args.push(...safePackages);
  }

  return new Promise((resolve) => {
    const child = spawn('npm', args, {
      cwd: project.rootPath,
      shell: false,
      env: { ...process.env, CI: 'true' },
    });

    let output = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      output += '\n[Timed out after 90s]\n';
    }, 90_000);

    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      const report = inspectProjectDependencies(projectId);
      recordAudit('dependency.install', 'user', project.name, 'failed', err.message);
      resolve({ success: false, exitCode: -1, output: err.message, report });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const report = inspectProjectDependencies(projectId);
      const success = code === 0;
      recordAudit(
        'dependency.install',
        'user',
        `${project.name} (${safePackages.length ? safePackages.join(', ') : 'manifest'})`,
        success ? 'success' : 'failed',
        `Exit code: ${code}`,
      );
      resolve({ success, exitCode: code, output: output.trim().slice(-8000), report });
    });
  });
}
