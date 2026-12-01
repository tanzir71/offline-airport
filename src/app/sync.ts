/* Outbox flush and fork sync. Both run only after the network proved itself with a real request. */
import { delSetting, getSetting, setSetting } from '../lib/db';
import { exportChangeSet } from '../lib/agent';
import { publicOf } from '../lib/discovery';
import { checkRepo, deviceFile, ForkError, readFile, writeFile, type ForkConfig } from '../lib/fork';
import { stable } from '../lib/hash';
import { publicKey } from '../lib/keys';
import { REPO } from '../lib/repo';
import { checkConnection, get, saveSettings } from './state';

export const getFork = () => getSetting<ForkConfig>('fork');
export async function saveFork(cfg: ForkConfig): Promise<void> { await setSetting('fork', cfg); }
export async function eraseFork(): Promise<void> { await delSetting('fork'); }

interface EditsFile { schema: 'oa-edits/v1'; device: string; key: string; updated: string; changesets: unknown[]; discoveries: unknown[] }
export async function editsFile(name: string, now: Date): Promise<EditsFile> {
  const s = get();
  const airports = [...new Set(s.overlay.map((e) => e.airport))].sort();
  return { schema: 'oa-edits/v1', device: name, key: await publicKey(), updated: now.toISOString(), changesets: airports.map((a) => exportChangeSet(a, s.overlay, now)).filter((c) => c.ops.length), discoveries: s.outbox.map(publicOf) };
}
const content = (f: EditsFile) => stable({ ...f, updated: '', changesets: f.changesets.map((c) => ({ ...(c as object), created: '' })) });

/** Commits this device's edits to the traveller's own fork. Returns the saved config. */
export async function syncFork(cfg: ForkConfig): Promise<ForkConfig> {
  await checkRepo(cfg);
  const now = new Date();
  let name = get().settings.deviceName;
  let path = deviceFile(name);
  let file = await editsFile(name, now);
  let remote = await readFile(cfg, path);
  if (remote) {
    let theirs: Partial<EditsFile> = {};
    try { theirs = JSON.parse(remote.text) as EditsFile; } catch { /* not ours */ }
    // Another device already uses this file name: take a new one instead of overwriting its edits.
    if (theirs.key !== file.key) {
      name = `${name}-${(file.key || crypto.randomUUID()).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toLowerCase()}`;
      await saveSettings({ deviceName: name });
      path = deviceFile(name);
      file = await editsFile(name, now);
      remote = await readFile(cfg, path);
    } else if (content(theirs as EditsFile) === content(file)) {
      const same = { ...cfg, lastSync: now.toISOString(), path, sha: remote.sha };
      await saveFork(same);
      return same;
    }
  }
  const sha = await writeFile(cfg, path, `${JSON.stringify(file, null, 2)}\n`, remote?.sha ?? null, `Edits from ${name}`);
  const next = { ...cfg, lastSync: now.toISOString(), path, sha };
  await saveFork(next);
  return next;
}

let running = false;
/** Runs on open, when the app becomes visible, and from "Send N pending". Returns a line to show. */
export async function flush(byHand = false): Promise<string> {
  if (running) return 'Already checking.';
  running = true;
  try {
    const n = get().outbox.filter((d) => d.state === 'waiting').length;
    if (!byHand && !n && !get().overlay.length) return '';
    const conn = await checkConnection();
    if (conn === 'portal') return 'A Wi-Fi login page answered. Log in first, then send.';
    if (conn !== 'online') return 'Still no internet. Everything stays here until there is.';
    const cfg = await getFork();
    if (cfg?.token && cfg.repo) {
      try { await syncFork(cfg); return byHand ? `Committed to ${cfg.repo}. For everyone else, open the pre-filled issue.` : ''; } catch (e) { return e instanceof ForkError ? e.message : 'The fork could not be reached.'; }
    }
    return REPO ? 'You are online. Open the pre-filled issue below and tap Submit.' : 'You are online, but this copy has no public repository. Share a link or sync with your fork.';
  } finally { running = false; }
}
export function startFlush(): void {
  void flush();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void flush(); });
  addEventListener('online', () => void flush());
}
