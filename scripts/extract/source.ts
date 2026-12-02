/* Downloads for the extraction scripts, cached in .cache/ so a rerun reads the disk, not the network. */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ROOT } from '../data';

const UA = 'airport-data-extraction/0.1';
const DAY = 86_400_000;
export const cachePath = (name: string) => resolve(ROOT, '.cache', name);

/** Fetches once, then reads the cached copy until it is older than maxAgeDays. */
export async function cached(name: string, url: string, init: RequestInit = {}, maxAgeDays = 30): Promise<string> {
  const file = cachePath(name);
  if (existsSync(file) && Date.now() - statSync(file).mtimeMs < maxAgeDays * DAY) return readFileSync(file, 'utf8');
  const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(120_000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const text = await r.text();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return text;
}

/** RFC 4180 CSV into objects keyed by the header row. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head!.length).map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!])));
}

export interface SparqlRow { [k: string]: { value: string; type: string } | undefined }
export async function sparql(name: string, query: string): Promise<SparqlRow[]> {
  const body = await cached(`wikidata/${name}.json`, 'https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }).toString() });
  return (JSON.parse(body) as { results: { bindings: SparqlRow[] } }).results.bindings;
}
export const qid = (uri: string) => uri.replace('http://www.wikidata.org/entity/', '');
