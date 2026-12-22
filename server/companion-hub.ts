import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CompanionPairingState, SystemRuntimeInfo } from '../shared/types.ts';
import { recordAudit } from './db.ts';

let pairingState: CompanionPairingState = {
  paired: false,
  pairingCode: generateCode(),
  pairingExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  allowedDirectories: [],
  capabilities: ['filesystem_read', 'filesystem_write_approved', 'local_runtime', 'winget_install_approved', 'ollama_bridge'],
  detectedRuntimes: [],
};

function generateCode(): string {
  const num = crypto.randomInt(100000, 999999);
  return `DEV-${String(num).slice(0, 3)}-${String(num).slice(3)}`;
}

export function getCompanionState(): CompanionPairingState {
  // Check stale heartbeat (> 60s)
  if (pairingState.paired && pairingState.lastHeartbeatAt) {
    const ageMs = Date.now() - new Date(pairingState.lastHeartbeatAt).getTime();
    if (ageMs > 60_000) {
      pairingState.paired = false;
    }
  }
  return pairingState;
}

export function rotatePairingCode(): CompanionPairingState {
  pairingState = {
    ...pairingState,
    paired: false,
    pairingCode: generateCode(),
    pairingExpiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  };
  recordAudit('companion.rotate_code', 'user', 'Windows Local Companion', 'success');
  return pairingState;
}

export function acceptCompanionHeartbeat(input: {
  pairingCode: string;
  hostPlatform: string;
  allowedDirectories: string[];
  detectedRuntimes: SystemRuntimeInfo[];
}): CompanionPairingState {
  const configuredSecret = process.env.DEVOS_COMPANION_SECRET?.trim();
  const validCode =
    input.pairingCode === pairingState.pairingCode &&
    Date.now() < new Date(pairingState.pairingExpiresAt).getTime();
  const validSecret = Boolean(configuredSecret && input.pairingCode === configuredSecret);

  if (!validCode && !validSecret) {
    throw new Error('Invalid or expired pairing code.');
  }

  pairingState = {
    ...pairingState,
    paired: true,
    lastHeartbeatAt: new Date().toISOString(),
    hostPlatform: input.hostPlatform,
    allowedDirectories: input.allowedDirectories.slice(0, 20),
    detectedRuntimes: input.detectedRuntimes.slice(0, 20),
  };
  return pairingState;
}

export function listCompanionPackageFiles(): Array<{ path: string; content: string }> {
  const pkgRoot = path.resolve(process.cwd(), 'packages/windows-companion');
  if (!fs.existsSync(pkgRoot)) return [];
  const results: Array<{ path: string; content: string }> = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        results.push({
          path: path.relative(pkgRoot, full).replace(/\\/g, '/'),
          content: fs.readFileSync(full, 'utf8'),
        });
      }
    }
  }
  walk(pkgRoot);
  return results.sort((a, b) => a.path.localeCompare(b.path));
}
