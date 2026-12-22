import AdmZip from 'adm-zip';
import path from 'node:path';
import type { ProjectSummary, ReferenceAttachment } from '../shared/types.ts';
import { getSessionSecret, hasSessionSecret, safeId } from './security.ts';
import { createProject, writeProjectFile } from './workspace-fs.ts';

const IGNORED_SEGMENTS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', '.venv', 'coverage']);

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.css',
  '.scss',
  '.html',
  '.htm',
  '.xml',
  '.svg',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.env',
  '.csv',
  '.tsv',
  '.sql',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.c',
  '.h',
  '.cpp',
  '.cs',
  '.php',
  '.sh',
  '.bat',
  '.ps1',
  '.dockerfile',
  '.gitignore',
]);

function isTextFilename(relPath: string, sample: Buffer): boolean {
  const base = path.posix.basename(relPath).toLowerCase();
  const ext = path.posix.extname(base);
  if (TEXT_EXTENSIONS.has(ext) || base === 'dockerfile' || base === 'readme' || base === 'license' || base === 'makefile') {
    return true;
  }
  const len = Math.min(sample.length, 512);
  if (len === 0) return true;
  let nullBytes = 0;
  for (let i = 0; i < len; i++) {
    if (sample[i] === 0) nullBytes++;
  }
  return nullBytes === 0;
}

function sanitizeZipEntryPath(entryName: string, stripLeadingFolder: boolean): string | null {
  let clean = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.endsWith('/')) return null;
  if (stripLeadingFolder) {
    const slash = clean.indexOf('/');
    if (slash === -1) return null;
    clean = clean.slice(slash + 1);
  }
  const normalized = path.posix.normalize(clean);
  if (!normalized || normalized === '.' || normalized.startsWith('..') || normalized.includes('/../') || path.posix.isAbsolute(normalized)) {
    return null;
  }
  const segments = normalized.split('/');
  if (segments.some((s) => IGNORED_SEGMENTS.has(s))) return null;
  return normalized;
}

function shouldStripTopLevelFolder(entryNames: string[]): boolean {
  const topFolders = new Set<string>();
  for (const raw of entryNames) {
    const clean = raw.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean) continue;
    const slash = clean.indexOf('/');
    if (slash === -1) return false;
    topFolders.add(clean.slice(0, slash));
    if (topFolders.size > 1) return false;
  }
  return topFolders.size === 1;
}

export interface ExtractedArchive {
  files: Array<{ path: string; content: string; size: number; buffer: Buffer; isText: boolean }>;
  allEntries: string[];
  totalBytes: number;
  truncated: boolean;
}

export function extractZipArchive(
  zipBuffer: Buffer,
  options?: { maxFiles?: number; maxTotalBytes?: number; maxFileBytes?: number; stripTopFolder?: boolean },
): ExtractedArchive {
  const maxFiles = options?.maxFiles ?? 120;
  const maxTotalBytes = options?.maxTotalBytes ?? 8 * 1024 * 1024;
  const maxFileBytes = options?.maxFileBytes ?? 512 * 1024;

  const zip = new AdmZip(zipBuffer);
  const entries = zip.getEntries();
  const rawNames = entries.filter((e) => !e.isDirectory).map((e) => e.entryName);
  const stripLeading = options?.stripTopFolder ?? shouldStripTopLevelFolder(rawNames);

  const files: ExtractedArchive['files'] = [];
  const allEntries: string[] = [];
  let totalBytes = 0;
  let truncated = false;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const rel = sanitizeZipEntryPath(entry.entryName, stripLeading);
    if (!rel) continue;
    allEntries.push(rel);

    if (files.length >= maxFiles || totalBytes >= maxTotalBytes) {
      truncated = true;
      continue;
    }

    const declaredSize = entry.header.size || 0;
    if (declaredSize > maxFileBytes) {
      truncated = true;
      continue;
    }

    const data = entry.getData();
    if (data.length > maxFileBytes || totalBytes + data.length > maxTotalBytes) {
      truncated = true;
      continue;
    }

    const text = isTextFilename(rel, data);
    totalBytes += data.length;
    files.push({
      path: rel,
      size: data.length,
      buffer: data,
      isText: text,
      content: text ? data.toString('utf8') : '',
    });
  }

  return { files, allEntries, totalBytes, truncated };
}

function buildArchiveTextSummary(label: string, extracted: ExtractedArchive, maxChars = 28000): string {
  const lines: string[] = [];
  lines.push(`Archive/Repository: ${label}`);
  lines.push(`Total files indexed: ${extracted.allEntries.length}${extracted.truncated ? ' (some large or extra files omitted)' : ''}`);
  lines.push('File tree:');
  for (const f of extracted.allEntries.slice(0, 80)) {
    lines.push(`- ${f}`);
  }
  if (extracted.allEntries.length > 80) {
    lines.push(`- ... (${extracted.allEntries.length - 80} more files)`);
  }

  let budget = maxChars - lines.join('\n').length;
  const prioritized = [...extracted.files]
    .filter((f) => f.isText && f.content.trim().length > 0)
    .sort((a, b) => {
      const score = (p: string) => {
        const lower = p.toLowerCase();
        if (lower === 'package.json' || lower === 'readme.md') return 0;
        if (lower === 'index.html' || lower.endsWith('/index.html')) return 1;
        if (lower.startsWith('src/') || lower.startsWith('app/') || lower.startsWith('server')) return 2;
        return 3;
      };
      return score(a.path) - score(b.path) || a.size - b.size;
    });

  lines.push('\nKey file contents:');
  for (const file of prioritized) {
    if (budget <= 400) break;
    const chunk = file.content.slice(0, Math.min(file.content.length, Math.min(budget - 120, 6000)));
    const block = `\n--- ${file.path} ---\n${chunk}${file.content.length > chunk.length ? '\n... (truncated)' : ''}`;
    lines.push(block);
    budget -= block.length;
  }

  return lines.join('\n');
}

function createProjectFromExtracted(name: string, description: string, extracted: ExtractedArchive): ProjectSummary {
  const slug =
    name
      .toLowerCase()
      .replace(/\.zip$/i, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'imported-project';

  const hasPackageJson = extracted.files.some((f) => f.path === 'package.json');
  const hasIndexHtml = extracted.files.some((f) => f.path === 'index.html');
  const hasPython = extracted.files.some((f) => f.path.endsWith('.py'));

  const template: ProjectSummary['template'] = hasIndexHtml && !hasPackageJson
    ? 'react-vite'
    : hasPackageJson
      ? 'node-express-ts'
      : hasPython
        ? 'python-cli'
        : 'blank';

  const project = createProject({ name: slug, description: description.slice(0, 220), template });

  for (const file of extracted.files) {
    if (!file.isText) continue;
    try {
      writeProjectFile(project.id, file.path, file.content, 'user', true);
    } catch {
      // skip files that cannot be written cleanly
    }
  }
  return project;
}

export function extractZipReference(input: {
  name: string;
  dataBase64: string;
  importAsProject?: boolean;
}): { attachment: ReferenceAttachment; project?: ProjectSummary } {
  const cleanB64 = input.dataBase64.replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded ZIP file is empty.');
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error('ZIP file exceeds the 10 MB upload limit.');
  }

  const extracted = extractZipArchive(buffer);
  if (extracted.allEntries.length === 0) {
    throw new Error('ZIP archive contains no readable files.');
  }

  const project = input.importAsProject
    ? createProjectFromExtracted(input.name, `Imported from ZIP archive ${input.name}`, extracted)
    : undefined;

  const attachment: ReferenceAttachment = {
    id: safeId('ref'),
    name: input.name,
    kind: 'zip',
    mimeType: 'application/zip',
    size: buffer.length,
    source: 'upload',
    textContent: buildArchiveTextSummary(input.name, extracted),
    fileList: extracted.allEntries.slice(0, 120),
    importedProjectId: project?.id,
  };

  return { attachment, project };
}

export function parseGithubRepoSpec(raw: string): { owner: string; repo: string; branch?: string } {
  const trimmed = raw.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const shorthand = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shorthand) {
    return { owner: shorthand[1], repo: shorthand[2] };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid GitHub URL (e.g. https://github.com/owner/repo) or owner/repo.');
  }
  if (parsed.protocol !== 'https:' || (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com')) {
    throw new Error('Only https://github.com/<owner>/<repo> repositories are allowed.');
  }
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('GitHub URL must include both owner and repository name.');
  }
  const owner = parts[0];
  const repo = parts[1];
  const branch = parts[2] === 'tree' && parts[3] ? parts[3] : undefined;
  return { owner, repo, branch };
}

export async function importGithubRepoReference(input: {
  repoUrl: string;
  importAsProject?: boolean;
}): Promise<{ attachment: ReferenceAttachment; project?: ProjectSummary }> {
  const { owner, repo, branch } = parseGithubRepoSpec(input.repoUrl);
  const token = hasSessionSecret('github_token') ? getSessionSecret('github_token') : process.env.GITHUB_TOKEN?.trim();

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'DevOS-Platform',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const metaResp = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
    headers,
    signal: AbortSignal.timeout(12_000),
  });
  if (!metaResp.ok) {
    if (metaResp.status === 404) {
      throw new Error(`Repository "${owner}/${repo}" not found (if private, add a GitHub token under Tools → GitHub Sync).`);
    }
    throw new Error(`GitHub API error (HTTP ${metaResp.status}).`);
  }
  const meta = (await metaResp.json()) as {
    full_name: string;
    description?: string | null;
    default_branch?: string;
    size?: number;
  };
  const targetBranch = branch || meta.default_branch || 'main';

  const zipResp = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball/${encodeURIComponent(targetBranch)}`,
    {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!zipResp.ok) {
    throw new Error(`Failed to download repository archive (HTTP ${zipResp.status}).`);
  }

  const arr = await zipResp.arrayBuffer();
  if (arr.byteLength > 12 * 1024 * 1024) {
    throw new Error('Repository archive exceeds the 12 MB import limit.');
  }
  const buffer = Buffer.from(arr);
  const extracted = extractZipArchive(buffer, { stripTopFolder: true });
  if (extracted.allEntries.length === 0) {
    throw new Error('Repository appears empty or contains only ignored build directories.');
  }

  const project = input.importAsProject
    ? createProjectFromExtracted(
        repo,
        meta.description || `Imported from GitHub ${meta.full_name} (${targetBranch})`,
        extracted,
      )
    : undefined;

  const attachment: ReferenceAttachment = {
    id: safeId('ref'),
    name: `${meta.full_name}@${targetBranch}`,
    kind: 'github',
    mimeType: 'application/vnd.github.repo',
    size: buffer.length,
    source: 'github',
    textContent: buildArchiveTextSummary(`${meta.full_name} (${targetBranch})${meta.description ? ` — ${meta.description}` : ''}`, extracted),
    fileList: extracted.allEntries.slice(0, 120),
    importedProjectId: project?.id,
  };

  return { attachment, project };
}
