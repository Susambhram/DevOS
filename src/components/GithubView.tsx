import { GitBranch, GitCommit, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { GitStatusReport, ProjectSummary } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface GithubViewProps {
  project: ProjectSummary;
}

export function GithubView({ project }: GithubViewProps) {
  const [status, setStatus] = useState<GitStatusReport | null>(null);
  const [commitMsg, setCommitMsg] = useState('Update workspace files from DevOS');
  const [tokenInput, setTokenInput] = useState('');
  const [repos, setRepos] = useState<Array<{ fullName: string; url: string; private: boolean; defaultBranch: string }>>([]);
  const [connectedUser, setConnectedUser] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const loadGit = useCallback(async () => {
    try {
      const res = await apiRequest<GitStatusReport>(`/api/projects/${project.id}/git`);
      setStatus(res);
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Git status failed.' });
    }
  }, [project.id]);

  useEffect(() => {
    void loadGit();
  }, [loadGit]);

  const handleInit = async () => {
    setNotice(null);
    try {
      const res = await apiRequest<GitStatusReport>(`/api/projects/${project.id}/git/init`, { method: 'POST' });
      setStatus(res);
      setNotice({ type: 'ok', text: `Initialized local git repository for ${project.name}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'git init failed.' });
    }
  };

  const handleCommit = async () => {
    setNotice(null);
    try {
      const res = await apiRequest<GitStatusReport>(`/api/projects/${project.id}/git/commit`, {
        method: 'POST',
        body: JSON.stringify({ message: commitMsg }),
      });
      setStatus(res);
      setNotice({ type: 'ok', text: 'Created local git commit.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Commit failed.' });
    }
  };

  const handleSaveSessionToken = async () => {
    setNotice(null);
    try {
      await apiRequest('/api/github/session-token', {
        method: 'POST',
        body: JSON.stringify({ token: tokenInput }),
      });
      setTokenInput('');
      setNotice({ type: 'ok', text: 'Stored GitHub token in encrypted server memory for this session.' });
      await loadGit();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to store token.' });
    }
  };

  const handleLoadRepos = async () => {
    setNotice(null);
    try {
      const res = await apiRequest<{
        connectedUser: string;
        repos: Array<{ fullName: string; url: string; private: boolean; defaultBranch: string }>;
      }>('/api/github/repos');
      setConnectedUser(res.connectedUser);
      setRepos(res.repos);
      setNotice({ type: 'ok', text: `Connected to GitHub as ${res.connectedUser}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to query GitHub API.' });
    }
  };

  const handleLinkRepo = async (fullName: string) => {
    await apiRequest(`/api/projects/${project.id}/git/link`, {
      method: 'POST',
      body: JSON.stringify({ fullName }),
    });
    setNotice({ type: 'ok', text: `Linked ${project.name} to ${fullName}.` });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F2532] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EAF2]">GitHub Sync & Local Git</h1>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Real local git CLI operations and authenticated GitHub REST API repository linking.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadGit()}
          className="flex items-center gap-1.5 rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#E6EAF2] hover:bg-[#1E2534]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-md border px-4 py-2.5 text-xs ${
            notice.type === 'ok'
              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
              : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-lg border border-[#1F2532] bg-[#0F1218] p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#E6EAF2]">
              <GitBranch className="h-4 w-4 text-[#3B82F6]" />
              <span>Local Repository ({project.name})</span>
            </h2>
            {status?.branch && <span className="font-mono text-xs text-[#98A2B3]">{status.branch}</span>}
          </div>

          {!status?.initialized ? (
            <div className="space-y-3">
              <p className="text-xs text-[#98A2B3]">
                No local git repository has been initialized inside {project.name} yet.
              </p>
              <button
                type="button"
                onClick={() => void handleInit()}
                className="rounded bg-[#3B82F6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2563EB]"
              >
                Initialize Git Repository
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-medium text-[#CBD2DF]">
                  Working Tree ({status.changedFiles.length} change(s))
                </h3>
                {status.changedFiles.length === 0 ? (
                  <p className="mt-1 text-xs text-[#667085]">Clean working tree.</p>
                ) : (
                  <ul className="mt-2 space-y-1 font-mono text-[11px] text-[#CBD2DF]">
                    {status.changedFiles.map((f) => (
                      <li key={f.path}>
                        <span className="mr-2 text-[#F59E0B]">{f.status}</span>
                        <span>{f.path}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs text-[#E6EAF2]"
                />
                <button
                  type="button"
                  onClick={() => void handleCommit()}
                  disabled={status.changedFiles.length === 0}
                  className="flex items-center gap-1.5 rounded bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-40"
                >
                  <GitCommit className="h-3.5 w-3.5" />
                  <span>Commit</span>
                </button>
              </div>

              <div>
                <h3 className="text-xs font-medium text-[#CBD2DF]">Recent Commits</h3>
                {status.recentCommits.length === 0 ? (
                  <p className="mt-1 text-xs text-[#667085]">No commits yet.</p>
                ) : (
                  <div className="mt-2 divide-y divide-[#1F2532] rounded border border-[#1F2532] bg-[#0B0D11]">
                    {status.recentCommits.map((c) => (
                      <div key={c.hash} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="truncate text-[#E6EAF2]">{c.message}</span>
                        <span className="font-mono text-[11px] text-[#667085] shrink-0">
                          {c.hash} · {c.date}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="space-y-4 rounded-lg border border-[#1F2532] bg-[#0F1218] p-5">
          <h2 className="text-sm font-semibold text-[#E6EAF2]">GitHub Remote API</h2>
          <p className="text-xs text-[#98A2B3]">
            {status?.githubTokenConfigured
              ? 'GitHub token detected on server. Load repositories to link this workspace.'
              : 'Configure GITHUB_TOKEN in server secrets or provide a session-only personal access token below.'}
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Session-only GitHub PAT (not written to disk)"
              className="min-w-0 flex-1 rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-1.5 text-xs text-[#E6EAF2]"
            />
            <button
              type="button"
              onClick={() => void handleSaveSessionToken()}
              className="rounded border border-[#262D3B] bg-[#141821] px-3 py-1.5 text-xs text-[#E6EAF2] hover:bg-[#1E2534]"
            >
              Set
            </button>
          </div>
          <button
            type="button"
            onClick={() => void handleLoadRepos()}
            className="rounded border border-[#2B4C86] bg-[#3B82F6]/15 px-3.5 py-1.5 text-xs font-medium text-[#93C5FD] hover:bg-[#3B82F6]/25"
          >
            Fetch Repositories
          </button>

          {connectedUser && (
            <p className="text-xs text-[#6EE7B7]">Authenticated as @{connectedUser}</p>
          )}
          {repos.length > 0 && (
            <div className="max-h-64 divide-y divide-[#1F2532] overflow-y-auto rounded border border-[#1F2532] bg-[#0B0D11]">
              {repos.map((r) => (
                <div key={r.fullName} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div>
                    <div className="font-mono text-[#E6EAF2]">{r.fullName}</div>
                    <div className="text-[11px] text-[#667085]">
                      {r.private ? 'Private' : 'Public'} · {r.defaultBranch}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLinkRepo(r.fullName)}
                    className="rounded border border-[#262D3B] bg-[#141821] px-2.5 py-1 text-[11px] text-[#E6EAF2] hover:bg-[#1E2534]"
                  >
                    Link
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
