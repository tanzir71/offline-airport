/* The overlay holds the user's edits. They sit on top of the shared records and always win.
   Each edit remembers a hash of the claim it was written against, so a later pack update that changed the same claim can be shown. */
import { quickHash } from './hash';
import type { AirportRecord, ChangeOp, Claim, Evidence } from './types';

export interface OverlayEdit {
  key: string;
  record_id: string;
  airport: string;
  /** Claim field, or @record / @lifecycle / @problem. */
  field: string;
  op: ChangeOp;
  baseHash: string | null;
  updatedAt: string;
  source: 'you' | 'agent' | 'friend';
  author: string;
}
export interface MergedRecord extends AirportRecord {
  edits?: Record<string, OverlayEdit>;
  /** Fields whose shared value changed after the edit was made. */
  conflicts?: string[];
}

export function fieldOf(op: ChangeOp): string {
  if (op.op === 'add_record') return '@record';
  if (op.op === 'set_lifecycle') return '@lifecycle';
  if (op.op === 'report_failure') return `@problem.${op.field}`;
  return op.field!;
}
export const keyOf = (recordId: string, field: string) => `${recordId}#${field}`;
export function baseHashOf(base: AirportRecord | undefined, field: string): string | null {
  if (!base) return null;
  if (field === '@lifecycle') return quickHash(base.lifecycle);
  if (field.startsWith('@')) return null;
  const c = base.claims[field];
  return c ? quickHash(c) : null;
}
export function makeEdit(op: ChangeOp, base: AirportRecord | undefined, source: OverlayEdit['source'], author: string, now: Date): OverlayEdit {
  const field = fieldOf(op);
  return { key: keyOf(op.record_id, field), record_id: op.record_id, airport: op.record_id.slice(0, 3), field, op, baseHash: baseHashOf(base, field), updatedAt: now.toISOString(), source, author };
}

function addEvidence(r: AirportRecord, ev: Evidence): string {
  for (const [k, e] of Object.entries(r.evidence)) if (quickHash(e) === quickHash(ev)) return k;
  const n = Object.keys(r.evidence).reduce((m, k) => Math.max(m, Number(k.slice(2)) || 0), 0) + 1;
  r.evidence[`ev${n}`] = ev;
  return `ev${n}`;
}
/** Applies one operation in place. There is no delete. */
export function applyOp(r: AirportRecord, op: ChangeOp): void {
  const date = op.evidence?.retrieved_at.slice(0, 10) ?? null;
  if (op.op === 'set_lifecycle') { r.lifecycle = op.value as AirportRecord['lifecycle']; return; }
  if (op.op === 'add_record' || op.op === 'report_failure' || !op.field || !op.evidence) return;
  const ev = addEvidence(r, op.evidence);
  const cur = r.claims[op.field];
  if (op.op === 'set') {
    const next: Claim = { ...(cur ?? {}), value: op.value ?? null, rank: 'preferred', status: 'verified', check_date: date, evidence: [ev] };
    delete next.alternates;
    r.claims[op.field] = next;
  } else if (op.op === 'confirm' && cur) {
    cur.check_date = date && (!cur.check_date || date > cur.check_date) ? date : cur.check_date;
    cur.evidence = [...new Set([...cur.evidence, ev])];
    if (cur.status === 'unverified' || cur.status === 'stale') cur.status = 'verified';
  } else if (op.op === 'add_alternate' && cur) {
    cur.alternates = [...(cur.alternates ?? []), { value: op.value ?? null, rank: 'normal', evidence: [ev] }];
    cur.status = 'disputed';
  }
}

export function mergeRecord(base: AirportRecord | undefined, edits: OverlayEdit[]): MergedRecord | null {
  const added = edits.find((e) => e.field === '@record');
  const start = base ?? (added?.op.record as AirportRecord | undefined);
  if (!start) return null;
  const list = edits.filter((e) => e !== added).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  if (!list.length && (base || !added)) return base ?? start;
  const out: MergedRecord = structuredClone(start);
  out.edits = {};
  const conflicts: string[] = [];
  if (added && !base) out.edits['@record'] = added;
  for (const e of list) {
    applyOp(out, e.op);
    out.edits[e.field] = e;
    if (base && !e.field.startsWith('@problem') && e.baseHash !== baseHashOf(base, e.field)) conflicts.push(e.field);
  }
  if (conflicts.length) out.conflicts = conflicts;
  return out;
}

export function mergeAirport(base: Record<string, AirportRecord>, overlay: OverlayEdit[]): Record<string, MergedRecord> {
  const by = new Map<string, OverlayEdit[]>();
  for (const e of overlay) by.set(e.record_id, [...(by.get(e.record_id) ?? []), e]);
  const out: Record<string, MergedRecord> = {};
  for (const id of new Set([...Object.keys(base), ...by.keys()])) {
    const m = mergeRecord(base[id], by.get(id) ?? []);
    if (m) out[id] = m;
  }
  return out;
}
