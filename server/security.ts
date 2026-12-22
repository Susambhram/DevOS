import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';

// Ephemeral in-memory encryption key for optional session-scoped external provider tokens.
// Never written to disk and never exposed to browsers.
const SESSION_VAULT_KEY = crypto.randomBytes(32);

interface EncryptedEntry {
  iv: string;
  tag: string;
  ciphertext: string;
}

const sessionVault = new Map<string, EncryptedEntry>();

export function setSessionSecret(slot: string, plaintext: string): void {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_VAULT_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  sessionVault.set(slot, {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  });
}

export function getSessionSecret(slot: string): string | undefined {
  const entry = sessionVault.get(slot);
  if (!entry) return undefined;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    SESSION_VAULT_KEY,
    Buffer.from(entry.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(entry.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(entry.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function hasSessionSecret(slot: string): boolean {
  return sessionVault.has(slot);
}

export function deleteSessionSecret(slot: string): void {
  sessionVault.delete(slot);
}

/**
 * Confinement check preventing path traversal outside baseDir.
 */
export function resolveSafeProjectPath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned.includes('\0')) {
    throw new Error('Invalid file path containing null byte.');
  }
  const target = path.resolve(resolvedBase, cleaned);
  if (target !== resolvedBase && !target.startsWith(resolvedBase + path.sep)) {
    throw new Error('Access denied: path escapes project workspace.');
  }
  return target;
}

/**
 * Strict SSRF guard for user-supplied outbound AI provider URLs.
 * Only allows public HTTPS hosts (blocks loopback, RFC1918, and cloud metadata IPs).
 */
export function validateExternalHttpsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid endpoint URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('External provider endpoints must use HTTPS.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Loopback and internal hosts are blocked from cloud gateway requests. Use Windows Local Companion for local models.');
  }
  if (net.isIP(hostname) === 4) {
    const parts = hostname.split('.').map(Number);
    const [a, b] = parts;
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      throw new Error('Private or link-local IP addresses are blocked from cloud gateway requests.');
    }
  }
  if (net.isIP(hostname) === 6 && (hostname.startsWith('fc') || hostname.startsWith('fd') || hostname.startsWith('fe80') || hostname === '::1')) {
    throw new Error('Private or link-local IPv6 addresses are blocked from cloud gateway requests.');
  }
  return parsed;
}

export const ALLOWED_BINARIES = new Set(['node', 'npm', 'npx', 'git', 'python3']);

export function assertAllowedCommand(binary: string, args: string[]): { binary: string; args: string[] } {
  const base = path.basename(binary);
  if (!ALLOWED_BINARIES.has(base)) {
    throw new Error(`Command "${base}" is not in the sandboxed runtime allowlist (${Array.from(ALLOWED_BINARIES).join(', ')}).`);
  }
  for (const arg of args) {
    if (typeof arg !== 'string' || arg.includes('\0')) {
      throw new Error('Invalid command argument.');
    }
  }
  return { binary: base, args };
}

export function isProtectedFile(relativePath: string, protectedList: string[]): boolean {
  const norm = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  return protectedList.some((pattern) => {
    const p = pattern.replace(/\\/g, '/').replace(/^\/+/, '');
    if (norm === p) return true;
    if (norm.endsWith(`/${p}`)) return true;
    if (p === '.env' && (norm === '.env' || norm.startsWith('.env.'))) return true;
    return false;
  });
}

export function safeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}
