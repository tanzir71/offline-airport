/* What is due, in the order it should be checked. `npm run queue` writes tasks/queue.json; every build writes the same ranking to stale.json. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAX_RECORDS, ON_SITE } from '../src/lib/checks';
import { freshness, ttlFor } from '../src/lib/freshness';
import type { AirportRecord, TtlTable } from '../src/lib/types';
import { airports, format, json, recordsOf, ROOT } from './data';

export interface DueField { record_id: string; field: string; status: string; check_date: string | null; ttl_days: number; overdue_days: number; sources: string[] }
export interface Task { id: string; airport: string; fields: DueField[] }

const FARE = new Set(['fare', 'price', 'rates', 'fees']);
/** Wi-Fi and fares first: they go wrong fastest and cost the most when they do. */
const urgent = (d: DueField) => d.record_id.split(':')[1] === 'wifi_network' || FARE.has(d.field);

export function dueOf(records: Record<string, AirportRecord>, ttl: TtlTable, now: Date): DueField[] {
  const out: DueField[] = [];
  for (const r of Object.values(records)) {
    if (r.lifecycle === 'closed') continue;
    for (const [field, c] of Object.entries(r.claims)) {
      const days = ttlFor(ttl, r.category, field);
      const f = freshness(c, days, now);
      if (!f || f.status === 'verified' || f.status === 'aging') continue;
      const refs = [...c.evidence, ...(c.alternates ?? []).flatMap((a) => a.evidence)];
      const sources = [...new Set(refs.map((k) => r.evidence[k]?.url).filter((u): u is string => !!u && u !== ON_SITE))];
      out.push({ record_id: r.id, field, status: f.status, check_date: c.check_date, ttl_days: days, overdue_days: f.ageDays === null ? 0 : Math.max(0, f.ageDays - days), sources });
    }
  }
  return out.sort(rank);
}
export function rank(a: DueField, b: DueField): number {
  return Number(urgent(b)) - Number(urgent(a)) || b.overdue_days - a.overdue_days || a.record_id.localeCompare(b.record_id) || a.field.localeCompare(b.field);
}
/** One airport and at most 25 records per task, the same limit a change set has. */
export function tasksFrom(iata: string, due: DueField[]): Task[] {
  const out: Task[] = [];
  const seen = new Set<string>();
  let cur: DueField[] = [];
  for (const d of due) {
    if (!seen.has(d.record_id) && seen.size === MAX_RECORDS) { out.push({ id: '', airport: iata, fields: cur }); cur = []; seen.clear(); }
    seen.add(d.record_id);
    cur.push(d);
  }
  if (cur.length) out.push({ id: '', airport: iata, fields: cur });
  return out.map((t, i) => ({ ...t, id: `${iata}-${i + 1}` }));
}
export function queue(now: Date): { tasks: Task[]; due: DueField[] } {
  const ttl = json<{ ttl: TtlTable }>('data/ttl.json').ttl;
  const per = airports().map((iata) => ({ iata, due: dueOf(recordsOf(iata), ttl, now) }));
  const tasks = per.flatMap((p) => tasksFrom(p.iata, p.due)).sort((a, b) => rank(a.fields[0]!, b.fields[0]!));
  return { tasks, due: per.flatMap((p) => p.due).sort(rank) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const now = new Date();
  const { tasks, due } = queue(now);
  mkdirSync(resolve(ROOT, 'tasks'), { recursive: true });
  writeFileSync(resolve(ROOT, 'tasks/queue.json'), format({ schema: 'oa-queue/v1', sample: true, generated: now.toISOString().slice(0, 10), tasks }));
  console.log(`${tasks.length} tasks, ${due.length} fields due`);
}
// touched by the test
