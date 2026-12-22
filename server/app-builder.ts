import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AppBuildResult, GatewayAttachmentInput, ProjectSummary, VerificationCheck } from '../shared/types.ts';
import { runGatewayCompletion } from './ai-gateway.ts';
import { loadDb, recordAudit, saveDb } from './db.ts';
import { resolveSafeProjectPath, safeId } from './security.ts';
import { createProject, getProject, listProjectFiles, readProjectFile, writeProjectFile } from './workspace-fs.ts';

const execFileAsync = promisify(execFile);

const BUILD_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    projectName: { type: 'string', description: 'Short lowercase hyphenated project slug.' },
    summary: { type: 'string', description: 'Brief summary of what was built and how it works.' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path inside the workspace.' },
          content: { type: 'string', description: 'Complete runnable file contents (no placeholders or ellipsis).' },
        },
        required: ['path', 'content'],
      },
    },
  },
  required: ['projectName', 'summary', 'files'],
};

const REPAIR_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'What caused the failures and how they were fixed.' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path to replace.' },
          content: { type: 'string', description: 'Complete fixed file contents.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  required: ['summary', 'files'],
};

function flattenFiles(projectId: string): string[] {
  const tree = listProjectFiles(projectId);
  const out: string[] = [];
  function walk(nodes: typeof tree) {
    for (const n of nodes) {
      if (n.type === 'file') out.push(n.path);
      if (n.children) walk(n.children);
    }
  }
  walk(tree);
  return out;
}

/**
 * Runs real static, structural, syntax, asset-link, and unit-test verification on a workspace project.
 */
export async function verifyProjectWorkspace(projectId: string): Promise<VerificationCheck[]> {
  const project = getProject(projectId);
  const files = flattenFiles(projectId);
  const checks: VerificationCheck[] = [];

  for (const rel of files) {
    const full = resolveSafeProjectPath(project.rootPath, rel);
    const ext = path.extname(rel).toLowerCase();

    // JSON integrity check
    if (ext === '.json') {
      try {
        JSON.parse(fs.readFileSync(full, 'utf8'));
        checks.push({ id: safeId('chk'), category: 'json', target: rel, passed: true, detail: 'Valid JSON syntax' });
      } catch (err) {
        checks.push({
          id: safeId('chk'),
          category: 'json',
          target: rel,
          passed: false,
          detail: err instanceof Error ? err.message : 'Invalid JSON',
        });
      }
      continue;
    }

    // JavaScript / ES module real syntax check using Node.js parser
    if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      try {
        await execFileAsync('node', ['--check', full], { timeout: 5000 });
        checks.push({ id: safeId('chk'), category: 'syntax', target: rel, passed: true, detail: 'node --check passed' });
      } catch (err) {
        const stderr = (err as { stderr?: string })?.stderr || (err instanceof Error ? err.message : 'Syntax error');
        checks.push({
          id: safeId('chk'),
          category: 'syntax',
          target: rel,
          passed: false,
          detail: stderr.trim().slice(0, 400),
        });
      }
      continue;
    }

    // HTML structure & relative asset reference check
    if (ext === '.html') {
      const html = fs.readFileSync(full, 'utf8');
      const hasHtmlTag = /<html[\s>]/i.test(html) || /<!doctype html>/i.test(html);
      const hasBody = /<body[\s>]/i.test(html);
      checks.push({
        id: safeId('chk'),
        category: 'html',
        target: rel,
        passed: hasHtmlTag && hasBody,
        detail: hasHtmlTag && hasBody ? 'Valid HTML document shell' : 'Missing doctype/html/body wrapper',
      });

      // Check local src="..." and href="..." references
      const refMatches = Array.from(html.matchAll(/(?:src|href)=["'](\.?\/?[^"'#:]+)["']/gi));
      for (const m of refMatches) {
        const ref = m[1].trim();
        if (/^(https?:|data:|mailto:|\/\/)/i.test(ref)) continue;
        const refClean = ref.split('?')[0].split('#')[0];
        if (!refClean) continue;
        try {
          const assetFull = resolveSafeProjectPath(project.rootPath, path.posix.join(path.posix.dirname(rel), refClean));
          const exists = fs.existsSync(assetFull);
          checks.push({
            id: safeId('chk'),
            category: 'assets',
            target: `${rel} -> ${refClean}`,
            passed: exists,
            detail: exists ? 'Referenced asset exists' : `Missing referenced file "${refClean}"`,
          });
        } catch {
          checks.push({
            id: safeId('chk'),
            category: 'assets',
            target: `${rel} -> ${refClean}`,
            passed: false,
            detail: 'Asset reference escapes workspace root',
          });
        }
      }
    }
  }

  // Run any Node unit tests located under test/*.test.js
  const testFiles = files.filter((f) => /^test\/.*\.test\.(js|mjs)$/i.test(f));
  for (const tf of testFiles) {
    const full = resolveSafeProjectPath(project.rootPath, tf);
    try {
      const { stdout, stderr } = await execFileAsync('node', [full], {
        cwd: project.rootPath,
        timeout: 12_000,
      });
      checks.push({
        id: safeId('chk'),
        category: 'test',
        target: tf,
        passed: true,
        detail: (stdout || stderr || 'Passed (exit 0)').trim().slice(0, 320),
      });
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      checks.push({
        id: safeId('chk'),
        category: 'test',
        target: tf,
        passed: false,
        detail: `${e.stderr || ''}\n${e.stdout || e.message || 'Test failed'}`.trim().slice(0, 400),
      });
    }
  }

  return checks;
}

function parseJsonPayload<T>(raw: string): T {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
  return JSON.parse(cleaned) as T;
}

export async function generateAndVerifyApp(input: {
  prompt: string;
  template: 'web-app' | 'node-api';
  projectName?: string;
  existingProjectId?: string;
  modelIdOverride?: string;
  attachments?: GatewayAttachmentInput[];
}): Promise<AppBuildResult> {
  const existingProject = input.existingProjectId ? getProject(input.existingProjectId) : null;
  const isEditMode = Boolean(existingProject);
  const isWeb = existingProject ? existingProject.runtime === 'static' : input.template === 'web-app';

  const systemInstruction = isEditMode
    ? isWeb
      ? 'You are DevOS App Editor. Carefully inspect any attached photos, screenshots, PDFs, documents, ZIP contents, or repository files and modify the existing self-contained HTML/CSS/JS web application accordingly. Preserve working features unless asked to change them. Return strict JSON matching the schema containing the complete updated files (no placeholders, no diffs, no ellipsis) using relative asset paths (./styles.css, ./app.js).'
      : 'You are DevOS App Editor. Carefully inspect any attached documents, schemas, ZIP contents, or repository files and modify the existing zero-dependency Node.js ES module HTTP API accordingly. Preserve working endpoints and tests unless asked to change them. Return strict JSON matching the schema containing the complete updated files (no placeholders, no diffs, no ellipsis).'
    : isWeb
      ? 'You are DevOS App Builder. Carefully inspect any attached photos, screenshots, PDFs, documents, ZIP contents, or repository files and build a complete, polished, responsive, self-contained HTML/CSS/JS web application with ZERO external build steps or unbundled imports. Always include index.html, styles.css, app.js, and package.json. Use dark modern styling, full interactive client-side state (localStorage persistence where helpful), clean error-free ES2022 JS, and relative asset paths (./styles.css, ./app.js). Return strict JSON matching the schema.'
      : 'You are DevOS App Builder. Carefully inspect any attached documents, schemas, ZIP contents, or repository files and build a complete, runnable zero-dependency Node.js ES module HTTP API using node:http (no external npm packages required so it runs immediately!). Always include package.json ("type": "module"), server.js, src/store.js, test/app.test.js (using node:assert/strict that tests core logic and exits 0), and README.md. Return strict JSON matching the schema.';

  let promptBody: string;
  if (existingProject) {
    const existingFiles = flattenFiles(existingProject.id).slice(0, 12);
    let charBudget = 24000;
    const snapshots: string[] = [];
    for (const rel of existingFiles) {
      if (charBudget <= 0) break;
      try {
        const fc = readProjectFile(existingProject.id, rel);
        const content = fc.content.slice(0, Math.min(fc.content.length, charBudget));
        snapshots.push(`--- ${rel} ---\n${content}`);
        charBudget -= content.length;
      } catch {
        // skip unreadable files
      }
    }
    promptBody = `Update this existing project ("${existingProject.name}") with the following changes:\n${input.prompt}\n\nCurrent workspace files:\n${snapshots.join('\n\n')}\n\nRequirements:\n- Preserve untouched working features and file paths.\n- Use any attached images, documents, ZIPs, or repositories accurately.\n- Return full updated contents for every file you create or modify.\n- Ensure every JavaScript file passes node --check.`;
  } else {
    promptBody = `Build this complete application:\n${input.prompt}\n\nRequirements:\n- Carefully follow any attached reference images, screenshots, documents, ZIPs, or repository files.\n- Include complete working code with zero TODOs or placeholders.\n- Make sure all referenced files match exact paths.\n- Ensure every JavaScript file passes node --check.`;
  }

  const genResp = await runGatewayCompletion({
    taskType: 'code_generation',
    modelIdOverride: input.modelIdOverride,
    systemInstruction,
    prompt: promptBody,
    jsonSchema: BUILD_SCHEMA,
    attachments: input.attachments,
  });

  const generated = parseJsonPayload<{
    projectName: string;
    summary: string;
    files: Array<{ path: string; content: string }>;
  }>(genResp.text);

  if (!Array.isArray(generated.files) || generated.files.length === 0) {
    throw new Error('Model returned no files for the generated application.');
  }

  let project: ProjectSummary;
  if (existingProject) {
    project = existingProject;
  } else {
    const slug = (input.projectName || generated.projectName || 'devos-app')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'devos-app';

    project = createProject({
      name: slug,
      description: generated.summary.slice(0, 220),
      template: isWeb ? 'react-vite' : 'node-express-ts',
    });
  }

  const filesCreated: string[] = [];
  for (const f of generated.files) {
    const cleanRel = f.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('..')) continue;
    writeProjectFile(project.id, cleanRel, f.content, 'agent', true);
    filesCreated.push(cleanRel);
  }

  // Real verification loop + automatic self-repair (max 2 repair passes)
  let checks = await verifyProjectWorkspace(project.id);
  let repairAttempts = 0;
  let modelUsed = genResp.modelUsed;
  let providerUsed = genResp.providerUsed;
  let fallbackUsed = genResp.fallbackUsed;
  const attempts = [...genResp.attempts];
  let summary = generated.summary;

  while (checks.some((c) => !c.passed) && repairAttempts < 2) {
    repairAttempts++;
    const failures = checks.filter((c) => !c.passed);
    const currentFiles = flattenFiles(project.id)
      .slice(0, 12)
      .map((rel) => {
        const fc = readProjectFile(project.id, rel);
        return `--- ${rel} ---\n${fc.content}`;
      })
      .join('\n\n');

    try {
      const repairResp = await runGatewayCompletion({
        taskType: 'debugging',
        modelIdOverride: input.modelIdOverride,
        systemInstruction:
          'You are DevOS Auto-Repair. Fix every reported verification error completely while preserving app functionality. Return strict JSON containing only the full updated files needed to fix the failures.',
        prompt: `Verification failures (attempt ${repairAttempts}):\n${failures.map((f) => `- [${f.category}] ${f.target}: ${f.detail}`).join('\n')}\n\nCurrent project files:\n${currentFiles}`,
        jsonSchema: REPAIR_SCHEMA,
      });

      const repaired = parseJsonPayload<{
        summary: string;
        files: Array<{ path: string; content: string }>;
      }>(repairResp.text);

      for (const rf of repaired.files ?? []) {
        const cleanRel = rf.path.replace(/\\/g, '/').replace(/^\/+/, '');
        if (!cleanRel || cleanRel.includes('..')) continue;
        writeProjectFile(project.id, cleanRel, rf.content, 'agent', true);
        if (!filesCreated.includes(cleanRel)) filesCreated.push(cleanRel);
      }

      modelUsed = repairResp.modelUsed;
      providerUsed = repairResp.providerUsed;
      fallbackUsed = fallbackUsed || repairResp.fallbackUsed;
      attempts.push(...repairResp.attempts);
      summary = `${generated.summary} (Auto-repair pass ${repairAttempts}: ${repaired.summary})`;
      checks = await verifyProjectWorkspace(project.id);
    } catch {
      break;
    }
  }

  const allPassed = checks.length > 0 && checks.every((c) => c.passed);
  const result: AppBuildResult = {
    project,
    modelUsed,
    providerUsed,
    fallbackUsed,
    attempts,
    mode: isEditMode ? 'edit' : 'create',
    summary,
    filesCreated,
    repairAttempts,
    checks,
    allPassed,
    referenceNames: input.attachments?.map((a) => a.name).filter(Boolean),
    builtAt: new Date().toISOString(),
  };

  const db = loadDb();
  db.buildHistory.unshift(result);
  if (db.buildHistory.length > 30) db.buildHistory = db.buildHistory.slice(0, 30);
  saveDb();

  recordAudit(
    isEditMode ? 'builder.edit' : 'builder.generate',
    'agent',
    project.name,
    allPassed ? 'success' : 'failed',
    `${filesCreated.length} files, ${repairAttempts} repair pass(es), ${checks.filter((c) => c.passed).length}/${checks.length} checks passed`,
  );

  return result;
}

export function listBuildHistory(): AppBuildResult[] {
  return loadDb().buildHistory;
}
