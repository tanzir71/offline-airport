/* npm run quote-check [-- patches/IST/file.json ...] [-- --report quotes.json]
   Fetches every archived_url in the change sets and asserts that the quote is on that page. Only web.archive.org is ever contacted. */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ON_SITE, parseChangeSet, type Notice } from '../src/lib/checks';
import type { ChangeSet, Evidence } from '../src/lib/types';
import { airports, format, json, list } from './data';

const SNAPSHOT = /^https:\/\/web\.archive\.org\/web\/(\d{4,14})[a-z_]*\/(https?:\/\/.+)$/;
const MAX_BYTES = 5_000_000;
const TIMEOUT = 25_000;
const DAY = 86_400_000;

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', hellip: '…' };
/** Visible text of a page, roughly. Good enough to look for a sentence in. */
export function pageText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/?(?:b|i|em|strong|span|a|u|small|sup|sub|font|mark|abbr)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (m, d?: string, h?: string, n?: string) => {
      const code = d ? Number(d) : h ? parseInt(h, 16) : 0;
      if (n) return ENTITY[n.toLowerCase()] ?? m;
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    });
}
const norm = (s: string) => s.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
export const quoteOnPage = (quote: string, html: string): boolean => norm(quote).length > 0 && norm(pageText(html)).includes(norm(quote));

const err = (code: string, where: string, message: string): Notice => ({ code, level: 'error', where, message });
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const stamp = (s: string) => { const p = s.padEnd(14, '0'); return Date.UTC(+p.slice(0, 4), Math.max(0, +p.slice(4, 6) - 1), Math.max(1, +p.slice(6, 8)), +p.slice(8, 10), +p.slice(10, 12), +p.slice(12, 14)); };

/** The checks that need no network. Null means the quote still has to be looked up. */
export function snapshotNotice(ev: Evidence, where: string, kind: ChangeSet['author']['kind']): Notice | null {
  if (ev.url === ON_SITE) return null;
  if (!ev.archived_url) return kind === 'agent' ? err('E_ARCHIVE_MISSING', where, 'An agent has to archive the page it quotes') : { code: 'W_ARCHIVE_MISSING', level: 'warning', where, message: 'No archived copy. Someone has to open the page.' };
  const m = SNAPSHOT.exec(ev.archived_url);
  if (!m) return err('E_EVIDENCE_ARCHIVE_URL', where, 'archived_url is not a Wayback snapshot');
  if (host(m[2]!) !== host(ev.url)) return err('E_ARCHIVE_OTHER_PAGE', where, `The snapshot is of ${host(m[2]!)}, the evidence of ${host(ev.url)}`);
  const at = stamp(m[1]!), read = Date.parse(ev.retrieved_at);
  if (read - at > 8 * DAY || at - read > 2 * DAY) return err('E_ARCHIVE_DATE', where, 'The snapshot and retrieved_at are more than a week apart');
  return null;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
async function get(url: string, f: Fetch): Promise<Response> {
  let at = url;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(at);
    if (u.protocol !== 'https:' || u.hostname !== 'web.archive.org' || u.port) throw new Error(`Redirected to ${u.host}`);
    const r = await f(u.href, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), headers: { Accept: 'text/html, text/plain;q=0.9' } });
    if (r.status < 300 || r.status >= 400) return r;
    const next = r.headers.get('location');
    if (!next) return r;
    at = new URL(next, u).href;
  }
  throw new Error('Too many redirects');
}
async function body(r: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
    n += c.length;
    if (n > MAX_BYTES) throw new Error('The page is over 5 MB');
    parts.push(c);
  }
  const all = Buffer.concat(parts);
  const charset = /charset=["']?([\w-]+)/i.exec(r.headers.get('content-type') ?? '')?.[1] ?? /charset=["']?([\w-]+)/i.exec(all.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(all); } catch { return new TextDecoder().decode(all); }
}

export async function checkQuote(ev: Evidence, where: string, kind: ChangeSet['author']['kind'], f: Fetch = fetch, wait = 4000): Promise<Notice | null> {
  const early = snapshotNotice(ev, where, kind);
  if (early || ev.url === ON_SITE || !ev.quote) return early;
  // "id_" asks Wayback for the page as it was captured, without its own toolbar.
  const raw = ev.archived_url!.replace(/^(https:\/\/web\.archive\.org\/web\/\d{4,14})[a-z_]*\//, '$1id_/');
  let last = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, wait * attempt));
    try {
      const r = await get(raw, f);
      if (r.status === 429 || r.status >= 500) { last = `HTTP ${r.status}`; continue; }
      if (!r.ok) return err('E_ARCHIVE_UNREACHABLE', where, `The snapshot answered ${r.status}`);
      const type = r.headers.get('content-type') ?? '';
      if (!/^(text\/|application\/(xhtml|json|xml))/.test(type)) return err('E_ARCHIVE_NOT_TEXT', where, `The snapshot is ${type || 'of unknown type'}, so the quote cannot be found in it`);
      return quoteOnPage(ev.quote, await body(r)) ? null : err('E_QUOTE_NOT_IN_ARCHIVE', where, 'The quote is not on the archived page');
    } catch (e) { last = e instanceof Error ? e.message : String(e); if (/^(Redirected|Too many|The page)/.test(last)) break; }
  }
  return err('E_ARCHIVE_UNREACHABLE', where, `The snapshot could not be read: ${last}`);
}

export function evidenceIn(cs: ChangeSet): { ev: Evidence; at: string }[] {
  return cs.ops.flatMap((op, i) => [
    ...(op.evidence && op.op !== 'report_failure' ? [{ ev: op.evidence, at: `/ops/${i}/evidence` }] : []),
    ...Object.entries(op.record?.evidence ?? {}).map(([k, ev]) => ({ ev, at: `/ops/${i}/record/evidence/${k}` })),
  ]);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const ri = args.indexOf('--report');
  const report = ri >= 0 ? args.splice(ri, 2)[1] : undefined;
  const files = args.length ? args : airports().flatMap((a) => list(`patches/${a}`).map((f) => `patches/${a}/${f}`));
  const notices: Notice[] = [];
  const seen = new Map<string, Notice | null>();
  let quotes = 0;
  for (const file of files) {
    const { changeSet, notices: bad } = parseChangeSet(json(file));
    if (!changeSet) { notices.push(...bad.map((n) => ({ ...n, where: `${file}${n.where}` }))); continue; }
    for (const { ev, at } of evidenceIn(changeSet)) {
      quotes++;
      const key = JSON.stringify([ev.archived_url, ev.quote, ev.url, ev.retrieved_at, changeSet.author.kind]);
      if (!seen.has(key)) seen.set(key, await checkQuote(ev, at, changeSet.author.kind));
      const n = seen.get(key);
      if (n) notices.push({ ...n, where: `${file}${at}` });
    }
  }
  const errors = notices.filter((n) => n.level === 'error');
  if (report) writeFileSync(report, format({ ok: !errors.length, notices }));
  for (const n of notices) console.log(`${n.code}  ${n.where}  ${n.message}`);
  console.log(`${files.length} change sets, ${quotes} quotes: ${errors.length} errors, ${notices.length - errors.length} warnings`);
  process.exit(errors.length ? 1 : 0);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
