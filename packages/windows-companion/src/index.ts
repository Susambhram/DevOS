import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface DetectedRuntime {
  name: string;
  binary: string;
  installed: boolean;
  version?: string;
}

async function probe(name: string, binary: string, args: string[]): Promise<DetectedRuntime> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, { timeout: 4000 });
    return {
      name,
      binary,
      installed: true,
      version: (stdout || stderr).trim().split('\n')[0],
    };
  } catch {
    return { name, binary, installed: false };
  }
}

export async function probeWindowsRuntimes(): Promise<DetectedRuntime[]> {
  return Promise.all([
    probe('Node.js', 'node', ['-v']),
    probe('npm', 'npm', ['-v']),
    probe('Git', 'git', ['--version']),
    probe('Python', 'python', ['--version']),
    probe('Docker', 'docker', ['--version']),
    probe('Ollama', 'ollama', ['--version']),
    probe('winget', 'winget', ['--version']),
  ]);
}

async function sendHeartbeat() {
  const devosUrl = process.env.DEVOS_URL;
  const pairingCode = process.env.DEVOS_PAIRING_CODE;
  const allowedDirs = (process.env.DEVOS_ALLOWED_DIRS || process.cwd())
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!devosUrl || !pairingCode) {
    console.error('Set DEVOS_URL and DEVOS_PAIRING_CODE before starting the companion.');
    process.exit(1);
  }

  const runtimes = await probeWindowsRuntimes();
  const resp = await fetch(`${devosUrl.replace(/\/$/, '')}/api/companion/heartbeat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairingCode,
      hostPlatform: `${os.platform()} ${os.release()} (${os.arch()})`,
      allowedDirectories: allowedDirs,
      detectedRuntimes: runtimes,
    }),
  });

  if (!resp.ok) {
    const txt = await resp.text();
    console.error(`Heartbeat rejected (${resp.status}): ${txt}`);
    return;
  }
  console.log(`[DevOS Companion] Heartbeat acknowledged at ${new Date().toISOString()}`);
}

void sendHeartbeat();
setInterval(() => void sendHeartbeat(), 20_000);
