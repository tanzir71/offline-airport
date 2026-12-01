/* Sync with your fork. Only the Contents API, only one file, always with the file's sha so nothing is overwritten blind. */
import { b64ToText, textToB64 } from './b64';

const API = 'https://api.github.com';
export interface ForkConfig { repo: string; token: string; lastSync?: string; path?: string; sha?: string }
export class ForkError extends Error {}

async function call(cfg: ForkConfig, path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`${API}/repos/${cfg.repo}/contents/${path}`, {
      ...init, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${cfg.token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch { throw new ForkError('GitHub could not be reached. Nothing was sent.'); }
}
function explain(status: number): string {
  if (status === 401) return 'GitHub refused the token. It may be expired or mistyped.';
  if (status === 403) return 'The token needs Contents: read and write on this repository.';
  if (status === 404) return 'Repository not found, or the token cannot see it.';
  if (status === 409 || status === 422) return 'The file changed on GitHub since the last sync. Sync again.';
  return `GitHub answered ${status}.`;
}
export async function checkRepo(cfg: ForkConfig): Promise<void> {
  const r = await call(cfg, '');
  if (!r.ok) throw new ForkError(explain(r.status));
}
export async function readFile(cfg: ForkConfig, path: string): Promise<{ text: string; sha: string } | null> {
  const r = await call(cfg, path);
  if (r.status === 404) return null;
  if (!r.ok) throw new ForkError(explain(r.status));
  const j = (await r.json()) as { content?: string; sha?: string };
  if (typeof j.content !== 'string' || typeof j.sha !== 'string') throw new ForkError('GitHub sent something unexpected.');
  return { text: b64ToText(j.content), sha: j.sha };
}
export async function writeFile(cfg: ForkConfig, path: string, text: string, sha: string | null, message: string): Promise<string> {
  const r = await call(cfg, path, { method: 'PUT', body: JSON.stringify({ message, content: textToB64(text), ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw new ForkError(explain(r.status));
  return ((await r.json()) as { content: { sha: string } }).content.sha;
}
export const deviceFile = (name: string) => `edits/${name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'this-phone'}.json`;
