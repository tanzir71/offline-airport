/* npm run apply: folds every merged change set in patches/ into data/, writes changelog/, and removes the applied file.
   Operations are judged one at a time. One that no longer fits the data is reported and left out. */
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyOp } from '../src/lib/overlay';
import { reviewChangeSet } from '../src/lib/review';
import type { AirportMeta, AirportRecord, Attempt, ChangeOp, ChangeSet, Json } from '../src/lib/types';
import { airports, DATA, format, json, list, metaOf, recordsOf, ROOT, secretsPath, splitSecrets } from './data';

const OUTCOMES = new Set(['unreachable', 'robots_disallow', 'bot_protection', 'paywalled', 'older_than_current', 'ambiguous_location', 'no_information_found', 'suspected_injection']);
const KEEP = 10;

export interface LogLine { at: string; patch: string; record_id: string; op: ChangeOp['op'] | 'attempt'; field?: string; old?: Json; new?: Json; url?: string; note?: string }
export interface Applied { records: Record<string, AirportRecord>; log: LogLine[]; skipped: { index: number; why: string }[] }

export function applySet(cs: unknown, patch: string, meta: AirportMeta, base: Record<string, AirportRecord>, now: Date): Applied {
  const records = structuredClone(base);
  const review = reviewChangeSet(cs, meta, base);
  const out: Applied = { records, log: [], skipped: [] };
  if (review.fatal.length || !review.changeSet) return { ...out, skipped: [{ index: -1, why: review.fatal.map((n) => `${n.code} ${n.message}`).join('; ') || 'not a change set' }] };
  for (const item of review.items) {
    const op = item.op;
    if (!op || item.errors.length) { out.skipped.push({ index: item.index, why: item.errors.map((n) => `${n.code} ${n.message}`).join('; ') }); continue; }
    if (item.warnings.some((n) => n.code === 'W_EXPECT_MISMATCH')) { out.skipped.push({ index: item.index, why: 'The value changed since this was written' }); continue; }
    const line: LogLine = { at: now.toISOString().slice(0, 10), patch, record_id: op.record_id, op: op.op, ...(op.field ? { field: op.field } : {}), ...(op.evidence ? { url: op.evidence.url } : {}), ...(op.note ? { note: op.note } : {}) };
    if (op.op === 'add_record') {
      if (records[op.record_id]) { out.skipped.push({ index: item.index, why: 'E_ID_EXISTS already added' }); continue; }
      records[op.record_id] = op.record!;
      line.new = op.record!.name.value;
    } else if (op.op !== 'report_failure') {
      const r = records[op.record_id]!;
      line.old = op.op === 'set_lifecycle' ? r.lifecycle : r.claims[op.field!]?.value ?? null;
      applyOp(r, op);
      line.new = op.op === 'set_lifecycle' ? r.lifecycle : op.op === 'add_alternate' ? op.value ?? null : r.claims[op.field!]?.value ?? null;
    }
    // A password belongs in one file only, never in the changelog.
    if (op.field === 'password') { delete line.old; delete line.new; }
    out.log.push(line);
  }
  for (const a of (cs as ChangeSet).attempts ?? []) {
    const r = a?.record_id ? records[a.record_id] : undefined;
    if ((a?.record_id && !r) || typeof a.field !== 'string' || !/^https?:\/\//.test(a.url) || !OUTCOMES.has(a.outcome) || Number.isNaN(Date.parse(a.ts))) { out.skipped.push({ index: -1, why: 'An attempt that is not readable' }); continue; }
    // A search for something not in the data yet ("is there a prayer room page?") belongs to the airport: the changelog keeps it.
    if (r) r.attempts = [...(r.attempts ?? []), { field: a.field, url: a.url, outcome: a.outcome, ts: a.ts } satisfies Attempt].slice(-KEEP);
    out.log.push({ at: now.toISOString().slice(0, 10), patch, record_id: r?.id ?? (cs as ChangeSet).airport, op: 'attempt', field: a.field, url: a.url, note: a.outcome });
  }
  return out;
}

function main(): void {
  const now = new Date();
  let sets = 0, ops = 0, left = 0;
  for (const iata of airports()) for (const f of list(`patches/${iata}`)) {
    const path = `patches/${iata}/${f}`;
    const done = applySet(json(path), path, metaOf(iata), recordsOf(iata), now);
    const { records, secrets } = splitSecrets(done.records);
    for (const s of done.skipped) { left++; console.log(`left out  ${path}/ops/${s.index}  ${s.why}`); }
    const touched = new Set(done.log.filter((l) => l.op !== 'report_failure' && l.record_id.includes(':')).map((l) => l.record_id.split(':')[1]!));
    for (const c of touched) {
      const ids = Object.keys(records).filter((id) => id.split(':')[1] === c).sort();
      writeFileSync(resolve(ROOT, `${DATA}/airports/${iata}/${c}.json`), format(Object.fromEntries(ids.map((id) => [id, records[id]]))));
    }
    if (touched.has('wifi_network') && Object.keys(secrets).length) {
      mkdirSync(resolve(ROOT, `${DATA}/secrets`), { recursive: true });
      writeFileSync(resolve(ROOT, secretsPath(iata)), format(secrets));
    }
    if (done.log.length) {
      mkdirSync(resolve(ROOT, 'changelog'), { recursive: true });
      appendFileSync(resolve(ROOT, `changelog/${iata}.jsonl`), done.log.map((l) => `${JSON.stringify(l)}\n`).join(''));
    }
    rmSync(resolve(ROOT, path));
    sets++;
    ops += done.log.length;
  }
  for (const iata of airports()) { const d = resolve(ROOT, 'patches', iata); if (existsSync(d) && !readdirSync(d).length) rmSync(d, { recursive: true }); }
  console.log(`${sets} change sets applied, ${ops} operations, ${left} left out`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
