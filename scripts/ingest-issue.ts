/* Turns a parsed discovery issue into a change set. Run by ingest-issue.yml with no token and no network.
   tsx scripts/ingest-issue.ts <parsed.json> <issue number> <out dir>
   Everything in the issue was typed by a stranger: it is checked, never trusted, and never reaches a shell. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { changeSetNotices, parseChangeSet, type Notice } from '../src/lib/checks';
import { parsePayload, verifyDiscovery, type PublicDiscovery } from '../src/lib/discovery';
import type { AirportMeta, AirportRecord, ChangeSet } from '../src/lib/types';
import { airports, format, metaOf, recordsOf } from './data';

export interface Ingested { changeSet: ChangeSet | null; kept: string[]; dropped: string[]; notes: string[] }
type Field = string | string[] | undefined;
const text = (v: Field) => (Array.isArray(v) ? v.join(', ') : v ?? '').trim();
/** Plain text that cannot mention anyone, link or format inside a pull request. */
export const plain = (s: string) => s.replace(/[^\p{L}\p{N} .,:;()/+–-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

export async function ingest(fields: Record<string, Field>, issue: number, load: (iata: string) => { meta: AirportMeta; records: Record<string, AirportRecord> } | null, now: Date): Promise<Ingested> {
  const out: Ingested = { changeSet: null, kept: [], dropped: [], notes: [] };
  const raw = text(fields.payload).replace(/^```[a-z]*\s*|\s*```$/g, '');
  if (!raw || raw === '_No response_') { out.notes.push('No signed payload. A person has to read this one.'); return out; }
  let list: PublicDiscovery[];
  try {
    const j = JSON.parse(raw) as unknown;
    list = parsePayload({ v: 1, d: Array.isArray(j) ? j : [j] });
  } catch (e) { out.notes.push(`The payload was refused: ${plain(e instanceof Error ? e.message : 'not readable')}`); return out; }
  const iata = list[0]!.airport;
  const at = load(iata);
  if (!at) { out.notes.push(`${iata} is not in the dataset.`); return out; }
  const keys = new Set(list.map((d) => d.key));
  const cs: ChangeSet = { schema: 'changeset/v1', airport: iata, created: now.toISOString(), author: { kind: 'crowd', name: `issue-${issue}` }, ops: [] };
  for (const d of list) {
    const name = plain(d.title);
    if (d.airport !== iata) { out.dropped.push(`${name}: one airport per issue`); continue; }
    if (!(await verifyDiscovery(d))) { out.dropped.push(`${name}: the signature does not match`); continue; }
    if (!d.op) { out.dropped.push(`${name}: a note with nothing to change`); continue; }
    const one = { ...cs, ops: [d.op] };
    const parsed = parseChangeSet(one);
    const bad: Notice[] = [...parsed.notices, ...(parsed.changeSet ? changeSetNotices(parsed.changeSet, at.meta, at.records) : [])].filter((n) => n.level === 'error');
    if (bad.length) { out.dropped.push(`${name}: ${[...new Set(bad.map((n) => n.code))].join(', ')}`); continue; }
    if (cs.ops.some((o) => o.op === 'add_record' && o.record_id === d.op!.record_id)) { out.dropped.push(`${name}: listed twice`); continue; }
    cs.ops.push(d.op);
    out.kept.push(`${d.op.op} ${d.op.record_id}${d.op.field ? ` ${d.op.field}` : ''}`);
  }
  out.notes.push(`${keys.size === 1 ? 'One device key' : `${keys.size} device keys`}. Nobody has checked these reports yet.`);
  if (cs.ops.length) out.changeSet = cs;
  return out;
}

export function summary(r: Ingested, issue: number): string {
  const l = (title: string, items: string[]) => (items.length ? [`### ${title}`, '', ...items.map((i) => `- \`${i.replace(/`/g, '')}\``), ''] : []);
  return [`Reports from issue ${issue}. Closes #${issue}.`, '', ...l('Kept', r.kept), ...l('Left out', r.dropped), ...r.notes, ''].join('\n');
}

async function main(): Promise<void> {
  const [file, num, dir] = process.argv.slice(2);
  const issue = Number(num);
  if (!file || !dir || !Number.isInteger(issue) || issue < 1) throw new Error('usage: ingest-issue <parsed.json> <issue> <out dir>');
  const known = new Set(airports());
  const now = new Date();
  const r = await ingest(JSON.parse(readFileSync(file, 'utf8')) as Record<string, Field>, issue, (a) => (known.has(a) ? { meta: metaOf(a), records: recordsOf(a) } : null), now);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'summary.md'), summary(r, issue));
  if (r.changeSet) {
    const to = resolve(dir, 'patches', r.changeSet.airport);
    mkdirSync(to, { recursive: true });
    writeFileSync(resolve(to, `${now.toISOString().slice(0, 10)}-issue-${issue}.json`), format(r.changeSet));
  }
  console.log(`${r.kept.length} kept, ${r.dropped.length} left out`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
