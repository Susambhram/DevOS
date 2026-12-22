import path from 'node:path';

export interface CompanionPolicy {
  allowedDirectories: string[];
  requireApprovalFor: string[];
}

export function isPathAuthorized(targetPath: string, allowedDirs: string[]): boolean {
  const resolved = path.resolve(targetPath);
  return allowedDirs.some((dir) => {
    const base = path.resolve(dir);
    return resolved === base || resolved.startsWith(base + path.sep);
  });
}

export const SENSITIVE_ACTIONS = new Set([
  'winget_install',
  'system_env_change',
  'file_delete',
  'protected_file_write',
  'arbitrary_command',
]);

export function requiresExplicitApproval(action: string): boolean {
  return SENSITIVE_ACTIONS.has(action);
}
