import fs from 'node:fs';
import path from 'node:path';
import type { FileContentResult, FileNode, ProjectSummary } from '../shared/types.ts';
import { loadDb, recordAudit, saveDb } from './db.ts';
import { isProtectedFile, resolveSafeProjectPath, safeId } from './security.ts';

export const WORKSPACES_ROOT = path.resolve(process.cwd(), '.devos-workspaces');

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '__pycache__']);

function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.json': 'json',
    '.html': 'html',
    '.css': 'css',
    '.md': 'markdown',
    '.py': 'python',
    '.yml': 'yaml',
    '.yaml': 'yaml',
    '.sh': 'shell',
    '.toml': 'ini',
    '.txt': 'plaintext',
    '.env': 'plaintext',
    '.dockerfile': 'dockerfile',
  };
  if (path.basename(filePath).toLowerCase() === 'dockerfile') return 'dockerfile';
  return map[ext] ?? 'plaintext';
}

function writeSeedFiles(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = resolveSafeProjectPath(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (!fs.existsSync(full)) {
      fs.writeFileSync(full, content, 'utf8');
    }
  }
}

export function seedStarterProjects(): void {
  fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  const db = loadDb();
  if (db.projects.length > 0) {
    // Ensure directories exist on disk
    for (const p of db.projects) {
      fs.mkdirSync(p.rootPath, { recursive: true });
    }
    return;
  }

  const now = new Date().toISOString();

  // Starter 1: Real runnable Node.js zero-dependency HTTP API
  const apiId = 'proj_task_api';
  const apiRoot = path.join(WORKSPACES_ROOT, apiId);
  writeSeedFiles(apiRoot, {
    'package.json': JSON.stringify(
      {
        name: 'acme-task-api',
        version: '1.0.0',
        type: 'module',
        private: true,
        scripts: {
          start: 'node server.js',
          test: 'node test/tasks.test.js',
        },
        dependencies: {
          express: '^4.21.2',
        },
      },
      null,
      2,
    ),
    'server.js': `import http from 'node:http';
import { listTasks, addTask, toggleTask } from './src/tasks.js';

const PORT = Number(process.env.PORT || 4100);

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');

  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200);
    return res.end(JSON.stringify({ status: 'ok', service: 'acme-task-api' }));
  }

  if (req.url === '/tasks' && req.method === 'GET') {
    res.writeHead(200);
    return res.end(JSON.stringify({ tasks: listTasks() }));
  }

  if (req.url === '/tasks' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const data = JSON.parse(body || '{}');
      if (!data.title || typeof data.title !== 'string') {
        res.writeHead(400);
        return res.end(JSON.stringify({ error: 'title is required' }));
      }
      const created = addTask(data.title.trim());
      res.writeHead(201);
      return res.end(JSON.stringify(created));
    } catch {
      res.writeHead(400);
      return res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
    }
  }

  const toggleMatch = req.url?.match(/^\\/tasks\\/([^/]+)\\/toggle$/);
  if (toggleMatch && req.method === 'POST') {
    const updated = toggleTask(toggleMatch[1]);
    if (!updated) {
      res.writeHead(404);
      return res.end(JSON.stringify({ error: 'Task not found' }));
    }
    res.writeHead(200);
    return res.end(JSON.stringify(updated));
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(\`acme-task-api listening on http://127.0.0.1:\${PORT}\`);
});
`,
    'src/tasks.js': `let nextId = 3;

const tasks = [
  { id: '1', title: 'Audit gateway retry policy', done: false },
  { id: '2', title: 'Verify Dockerfile healthcheck', done: true },
];

export function listTasks() {
  return [...tasks];
}

export function addTask(title) {
  const item = { id: String(nextId++), title, done: false };
  tasks.push(item);
  return item;
}

export function toggleTask(id) {
  const found = tasks.find((t) => t.id === id);
  if (!found) return null;
  found.done = !found.done;
  return found;
}
`,
    'test/tasks.test.js': `import assert from 'node:assert/strict';
import { listTasks, addTask, toggleTask } from '../src/tasks.js';

const initial = listTasks();
assert.ok(initial.length >= 2, 'Should seed initial tasks');

const created = addTask('Write integration tests');
assert.equal(created.done, false);

const toggled = toggleTask(created.id);
assert.equal(toggled?.done, true);

console.log('All task store tests passed (' + listTasks().length + ' total tasks).');
`,
    'Dockerfile': `FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 4100
CMD ["node", "server.js"]
`,
    '.gitignore': `node_modules\n.env\ndist\n`,
    'README.md': `# Acme Task API\n\nStarter Node.js HTTP service managed in DevOS.\n\n## Endpoints\n- \`GET /health\`\n- \`GET /tasks\`\n- \`POST /tasks\`\n- \`POST /tasks/:id/toggle\`\n\n## Run tests\nUse the Runtime tab or run \`node test/tasks.test.js\`.\n`,
  });

  // Starter 2: Previewable web application
  const webId = 'proj_pulse_web';
  const webRoot = path.join(WORKSPACES_ROOT, webId);
  writeSeedFiles(webRoot, {
    'package.json': JSON.stringify(
      {
        name: 'pulse-status-page',
        version: '0.1.0',
        private: true,
        scripts: {
          build: 'echo Static build ready',
        },
        dependencies: {},
      },
      null,
      2,
    ),
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Pulse Status</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="shell">
      <header>
        <h1>Pulse Service Status</h1>
        <p>Live previewable frontend workspace inside DevOS.</p>
      </header>
      <section class="grid" id="services"></section>
      <div class="actions">
        <button id="refreshBtn">Re-check sample latency</button>
      </div>
    </main>
    <script src="./app.js"></script>
  </body>
</html>
`,
    'styles.css': `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, sans-serif;
  background: #0d1117;
  color: #e6edf3;
  min-height: 100vh;
  padding: 32px;
}
.shell { max-width: 720px; margin: 0 auto; }
header h1 { font-size: 24px; font-weight: 600; margin-bottom: 6px; }
header p { color: #8b949e; font-size: 14px; margin-bottom: 24px; }
.grid { display: grid; gap: 12px; }
.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #161b22;
  border: 1px solid #30363d;
  border-radius: 8px;
  padding: 14px 16px;
}
.name { font-weight: 500; }
.meta { color: #3fb950; font-size: 13px; font-family: monospace; }
.actions { margin-top: 20px; }
button {
  background: #2f81f7;
  color: white;
  border: none;
  border-radius: 6px;
  padding: 9px 14px;
  font-size: 13px;
  cursor: pointer;
}
button:hover { background: #1f6feb; }
`,
    'app.js': `const services = [
  { name: 'API Gateway', state: 'Operational', ms: 38 },
  { name: 'Worker Queue', state: 'Operational', ms: 19 },
  { name: 'Artifact Registry', state: 'Operational', ms: 54 },
];

function render() {
  const host = document.getElementById('services');
  host.innerHTML = '';
  for (const svc of services) {
    const row = document.createElement('div');
    row.className = 'row';
    const left = document.createElement('span');
    left.className = 'name';
    left.textContent = svc.name;
    const right = document.createElement('span');
    right.className = 'meta';
    right.textContent = svc.state + ' · ' + svc.ms + 'ms';
    row.append(left, right);
    host.append(row);
  }
}

document.getElementById('refreshBtn').addEventListener('click', () => {
  for (const svc of services) {
    svc.ms = Math.max(12, svc.ms + Math.round((Math.random() - 0.5) * 18));
  }
  render();
});

render();
`,
    '.gitignore': `node_modules\ndist\n`,
    'README.md': `# Pulse Status Page\n\nInteractive HTML/CSS/JS workspace with built-in preview inside DevOS.\n`,
  });

  db.projects.push(
    {
      id: apiId,
      name: 'acme-task-api',
      description: 'Runnable Node.js HTTP REST API with built-in unit test suite and Dockerfile.',
      template: 'node-express-ts',
      rootPath: apiRoot,
      runtime: 'node',
      entryPoint: 'server.js',
      createdAt: now,
      updatedAt: now,
      gitInitialized: false,
      protectedFiles: ['.env', 'package-lock.json', 'Dockerfile'],
    },
    {
      id: webId,
      name: 'pulse-status-page',
      description: 'Previewable HTML/CSS/JS web application editable live in Monaco.',
      template: 'react-vite',
      rootPath: webRoot,
      runtime: 'static',
      entryPoint: 'index.html',
      createdAt: now,
      updatedAt: now,
      gitInitialized: false,
      protectedFiles: ['.env'],
    },
  );
  saveDb();
}

export function listProjects(): ProjectSummary[] {
  return loadDb().projects;
}

export function getProject(projectId: string): ProjectSummary {
  const proj = loadDb().projects.find((p) => p.id === projectId);
  if (!proj) throw new Error(`Project "${projectId}" not found.`);
  return proj;
}

export function createProject(input: {
  name: string;
  description?: string;
  template: ProjectSummary['template'];
}): ProjectSummary {
  const cleanName = input.name.trim().replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase();
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Project name must contain at least 2 alphanumeric characters.');
  }
  const id = safeId('proj');
  const rootPath = path.join(WORKSPACES_ROOT, id);
  const now = new Date().toISOString();

  const starterFiles: Record<string, string> =
    input.template === 'python-cli'
      ? {
          'main.py': `def main():\n    print("Hello from ${cleanName} in DevOS")\n\nif __name__ == "__main__":\n    main()\n`,
          'requirements.txt': `# Add Python packages here\n`,
          'README.md': `# ${cleanName}\n\nPython CLI starter project.\n`,
        }
      : input.template === 'node-express-ts'
        ? {
            'package.json': JSON.stringify(
              {
                name: cleanName,
                version: '0.1.0',
                type: 'module',
                scripts: { start: 'node index.js' },
                dependencies: {},
              },
              null,
              2,
            ),
            'index.js': `console.log('Running ${cleanName} from DevOS runtime');\n`,
            'README.md': `# ${cleanName}\n\nNode.js starter project.\n`,
          }
        : input.template === 'react-vite'
          ? {
              'package.json': JSON.stringify({ name: cleanName, version: '0.1.0', private: true, dependencies: {} }, null, 2),
              'index.html': `<!doctype html><html><head><meta charset="utf-8"><title>${cleanName}</title></head><body style="font-family:system-ui;background:#0d1117;color:#e6edf3;padding:24px;"><h1>${cleanName}</h1><p>Edit index.html to see live updates.</p></body></html>`,
              'README.md': `# ${cleanName}\n\nWeb starter project.\n`,
            }
          : {
              'README.md': `# ${cleanName}\n\nEmpty workspace created in DevOS.\n`,
            };

  writeSeedFiles(rootPath, starterFiles);

  const project: ProjectSummary = {
    id,
    name: cleanName,
    description: input.description?.trim() || 'DevOS managed workspace project.',
    template: input.template,
    rootPath,
    runtime: input.template === 'python-cli' ? 'python' : input.template === 'react-vite' ? 'static' : 'node',
    entryPoint:
      input.template === 'python-cli'
        ? 'main.py'
        : input.template === 'react-vite'
          ? 'index.html'
          : input.template === 'node-express-ts'
            ? 'index.js'
            : 'README.md',
    createdAt: now,
    updatedAt: now,
    gitInitialized: false,
    protectedFiles: ['.env', 'package-lock.json', 'Dockerfile'],
  };

  const db = loadDb();
  db.projects.unshift(project);
  saveDb();
  recordAudit('project.create', 'user', project.name, 'success', `Template: ${input.template}`);
  return project;
}

function buildTree(baseRoot: string, currentDir: string, depth = 0): FileNode[] {
  if (depth > 6) return [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const nodes: FileNode[] = [];
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(baseRoot, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      nodes.push({
        name: entry.name,
        path: rel,
        type: 'directory',
        children: buildTree(baseRoot, full, depth + 1),
      });
    } else if (entry.isFile()) {
      const stat = fs.statSync(full);
      nodes.push({
        name: entry.name,
        path: rel,
        type: 'file',
        size: stat.size,
      });
    }
  }
  return nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function listProjectFiles(projectId: string): FileNode[] {
  const project = getProject(projectId);
  fs.mkdirSync(project.rootPath, { recursive: true });
  return buildTree(project.rootPath, project.rootPath);
}

export function readProjectFile(projectId: string, relativePath: string): FileContentResult {
  const project = getProject(projectId);
  const full = resolveSafeProjectPath(project.rootPath, relativePath);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File "${relativePath}" does not exist.`);
  }
  const content = fs.readFileSync(full, 'utf8');
  return {
    path: relativePath.replace(/\\/g, '/').replace(/^\/+/, ''),
    content,
    language: detectLanguage(relativePath),
    size: Buffer.byteLength(content, 'utf8'),
    isProtected: isProtectedFile(relativePath, project.protectedFiles),
  };
}

export function writeProjectFile(
  projectId: string,
  relativePath: string,
  content: string,
  actor: 'user' | 'agent' = 'user',
  allowProtected = false,
): { path: string; size: number } {
  const project = getProject(projectId);
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) throw new Error('File path cannot be empty.');
  if (isProtectedFile(normalized, project.protectedFiles) && !allowProtected) {
    throw new Error(`"${normalized}" is a protected file. Submit an approval request before modifying it.`);
  }
  const full = resolveSafeProjectPath(project.rootPath, normalized);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  project.updatedAt = new Date().toISOString();
  saveDb();
  recordAudit('file.write', actor, `${project.name}/${normalized}`, 'success');
  return { path: normalized, size: Buffer.byteLength(content, 'utf8') };
}

export function deleteProjectFile(
  projectId: string,
  relativePath: string,
  allowProtected = false,
): void {
  const project = getProject(projectId);
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (isProtectedFile(normalized, project.protectedFiles) && !allowProtected) {
    throw new Error(`"${normalized}" is protected. Approval is required to delete it.`);
  }
  const full = resolveSafeProjectPath(project.rootPath, normalized);
  if (!fs.existsSync(full)) throw new Error(`File "${normalized}" does not exist.`);
  fs.rmSync(full, { recursive: true, force: true });
  project.updatedAt = new Date().toISOString();
  saveDb();
  recordAudit('file.delete', 'user', `${project.name}/${normalized}`, 'success');
}

export function searchProjectFiles(
  projectId: string,
  query: string,
): Array<{ path: string; line: number; preview: string }> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const project = getProject(projectId);
  const results: Array<{ path: string; line: number; preview: string }> = [];

  function walk(dir: string) {
    if (results.length >= 60) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const stat = fs.statSync(full);
        if (stat.size > 250_000) continue;
        try {
          const text = fs.readFileSync(full, 'utf8');
          const lines = text.split('\n');
          const rel = path.relative(project.rootPath, full).replace(/\\/g, '/');
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(q)) {
              results.push({ path: rel, line: i + 1, preview: lines[i].trim().slice(0, 140) });
              if (results.length >= 60) return;
            }
          }
        } catch {
          // skip unreadable binary files
        }
      }
    }
  }

  walk(project.rootPath);
  return results;
}

export function buildProjectContextSnippet(projectId: string, maxChars = 12000): string {
  const project = getProject(projectId);
  const tree = listProjectFiles(projectId);
  const paths: string[] = [];
  function flatten(nodes: FileNode[]) {
    for (const n of nodes) {
      if (n.type === 'file') paths.push(n.path);
      if (n.children) flatten(n.children);
    }
  }
  flatten(tree);

  let snippet = `Project: ${project.name} (runtime: ${project.runtime}, entry: ${project.entryPoint})\nFiles:\n${paths.map((p) => `- ${p}`).join('\n')}\n\n`;
  for (const rel of paths.slice(0, 10)) {
    if (snippet.length >= maxChars) break;
    try {
      const f = readProjectFile(projectId, rel);
      const chunk = f.content.slice(0, 2200);
      snippet += `--- ${rel} ---\n${chunk}\n\n`;
    } catch {
      // ignore
    }
  }
  return snippet.slice(0, maxChars);
}
