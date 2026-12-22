import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GitStatusReport } from '../shared/types.ts';
import { loadDb, recordAudit, saveDb } from './db.ts';
import { getSessionSecret, hasSessionSecret, setSessionSecret } from './security.ts';
import { getProject } from './workspace-fs.ts';

const execFileAsync = promisify(execFile);

function resolveGithubToken(): string | undefined {
  if (hasSessionSecret('github_token')) return getSessionSecret('github_token');
  const envTok = process.env.GITHUB_TOKEN?.trim();
  return envTok || undefined;
}

export function setSessionGithubToken(token: string): void {
  if (!token.trim()) throw new Error('GitHub token cannot be empty.');
  setSessionSecret('github_token', token.trim());
  recordAudit('github.token_set', 'user', 'session_vault', 'success');
}

export async function getGitStatusReport(projectId: string): Promise<GitStatusReport> {
  const project = getProject(projectId);
  const token = resolveGithubToken();

  let gitAvailable = true;
  try {
    await execFileAsync('git', ['--version'], { timeout: 3000 });
  } catch {
    gitAvailable = false;
  }

  if (!gitAvailable) {
    return {
      projectId,
      gitAvailable: false,
      initialized: false,
      changedFiles: [],
      recentCommits: [],
      remoteConfigured: false,
      githubTokenConfigured: Boolean(token),
      error: 'git CLI is not installed in the host environment.',
    };
  }

  const gitDirExists = fs.existsSync(path.join(project.rootPath, '.git'));
  if (!gitDirExists) {
    return {
      projectId,
      gitAvailable: true,
      initialized: false,
      changedFiles: [],
      recentCommits: [],
      remoteConfigured: false,
      githubTokenConfigured: Boolean(token),
    };
  }

  try {
    const [branchRes, statusRes, logRes, remoteRes] = await Promise.all([
      execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: project.rootPath }).catch(() => ({ stdout: 'main' })),
      execFileAsync('git', ['status', '--porcelain'], { cwd: project.rootPath }),
      execFileAsync('git', ['log', '-n', '10', '--pretty=format:%h|%an|%ad|%s', '--date=short'], { cwd: project.rootPath }).catch(() => ({ stdout: '' })),
      execFileAsync('git', ['remote', 'get-url', 'origin'], { cwd: project.rootPath }).catch(() => ({ stdout: '' })),
    ]);

    const changedFiles = statusRes.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => ({
        status: line.slice(0, 2).trim() || 'M',
        path: line.slice(3).trim(),
      }));

    const recentCommits = logRes.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, author, date, ...msgParts] = line.split('|');
        return { hash, author, date, message: msgParts.join('|') };
      });

    const remoteUrl = remoteRes.stdout.trim() || undefined;
    project.gitInitialized = true;
    saveDb();

    return {
      projectId,
      gitAvailable: true,
      initialized: true,
      branch: branchRes.stdout.trim() || 'main',
      clean: changedFiles.length === 0,
      changedFiles,
      recentCommits,
      remoteConfigured: Boolean(remoteUrl),
      remoteUrl,
      githubTokenConfigured: Boolean(token),
    };
  } catch (err) {
    return {
      projectId,
      gitAvailable: true,
      initialized: true,
      changedFiles: [],
      recentCommits: [],
      remoteConfigured: false,
      githubTokenConfigured: Boolean(token),
      error: err instanceof Error ? err.message : 'Failed to inspect git repository.',
    };
  }
}

export async function initGitRepo(projectId: string): Promise<GitStatusReport> {
  const project = getProject(projectId);
  await execFileAsync('git', ['init', '-b', 'main'], { cwd: project.rootPath });
  await execFileAsync('git', ['config', 'user.name', 'DevOS Workspace'], { cwd: project.rootPath });
  await execFileAsync('git', ['config', 'user.email', 'devos@local.workspace'], { cwd: project.rootPath });
  project.gitInitialized = true;
  saveDb();
  recordAudit('git.init', 'user', project.name, 'success');
  return getGitStatusReport(projectId);
}

export async function commitLocalChanges(projectId: string, message: string): Promise<GitStatusReport> {
  const project = getProject(projectId);
  const cleanMsg = message.trim() || 'Update workspace files';
  await execFileAsync('git', ['add', '-A'], { cwd: project.rootPath });
  await execFileAsync('git', ['commit', '-m', cleanMsg], { cwd: project.rootPath });
  recordAudit('git.commit', 'user', project.name, 'success', cleanMsg);
  return getGitStatusReport(projectId);
}

export async function fetchGithubRepos(): Promise<{
  connectedUser: string;
  repos: Array<{ fullName: string; url: string; private: boolean; defaultBranch: string }>;
}> {
  const token = resolveGithubToken();
  if (!token) {
    throw new Error('GITHUB_TOKEN is not configured. Provide a session token or set GITHUB_TOKEN in server secrets.');
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'DevOS-Platform',
  };

  const [userResp, reposResp] = await Promise.all([
    fetch('https://api.github.com/user', { headers, signal: AbortSignal.timeout(10000) }),
    fetch('https://api.github.com/user/repos?per_page=20&sort=updated', { headers, signal: AbortSignal.timeout(10000) }),
  ]);

  if (!userResp.ok) {
    throw new Error(`GitHub authentication failed (HTTP ${userResp.status}). Verify your token scopes.`);
  }
  const userJson = (await userResp.json()) as { login: string };
  const reposJson = reposResp.ok
    ? ((await reposResp.json()) as Array<{ full_name: string; html_url: string; private: boolean; default_branch: string }>)
    : [];

  return {
    connectedUser: userJson.login,
    repos: reposJson.map((r) => ({
      fullName: r.full_name,
      url: r.html_url,
      private: r.private,
      defaultBranch: r.default_branch,
    })),
  };
}

export function linkGithubRepo(projectId: string, fullName: string): void {
  const db = loadDb();
  const project = db.projects.find((p) => p.id === projectId);
  if (!project) throw new Error('Project not found.');
  project.githubRepo = fullName.trim();
  saveDb();
  recordAudit('github.link', 'user', `${project.name} -> ${fullName}`, 'success');
}
