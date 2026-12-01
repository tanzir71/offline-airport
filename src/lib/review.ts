/* Turns a change set into rows a person can accept or reject one by one. Used by M17 and D02. */
import { changeSetNotices, parseChangeSet, quoteFound, type Notice } from './checks';
import { CATEGORY, fieldLabel, valueText } from './labels';
import { makeEdit, type OverlayEdit } from './overlay';
import type { AirportMeta, AirportRecord, Category, ChangeOp, ChangeSet } from './types';

export interface ReviewItem {
  index: number;
  op: ChangeOp | null;
  label: string;
  oldText: string;
  newText: string;
  cut: boolean;
  host: string;
  quote: boolean | null;
  disputed: boolean;
  errors: Notice[];
  warnings: Notice[];
}
export interface Review { airport: string; author: string; created: string; stillDue: number | null; items: ReviewItem[]; fatal: Notice[]; changeSet: ChangeSet | null }

const host = (u: string | undefined) => { try { return u ? new URL(u).hostname.replace(/^www\./, '') : ''; } catch { return ''; } };
const LIFE: Record<string, string> = { active: 'Open', closed: 'Closed', moved: 'Moved' };

function describe(op: ChangeOp, cur: AirportRecord | undefined): Pick<ReviewItem, 'label' | 'oldText' | 'newText' | 'cut'> {
  const cat = CATEGORY[op.record_id.split(':')[1] as Category];
  const name = cur && op.record_id.split(':')[1] === 'metro' ? cur.name.value.replace(/ to .*/, '') : cat?.one ?? op.record_id;
  const val = (f: string, v: unknown) => (v === null || v === undefined ? '—' : valueText(f, v as never));
  const f = op.field ?? '';
  const old = cur?.claims[f]?.value;
  const label = `${name} · ${op.op === 'set_lifecycle' ? 'status' : op.op === 'add_record' ? 'new place' : fieldLabel(f).toLowerCase().replace('last departure', 'last train')}`;
  if (op.op === 'confirm') return { label, oldText: val(f, old), newText: 'Same value, re-verified', cut: false };
  if (op.op === 'set') return { label, oldText: val(f, old), newText: val(f, op.value), cut: old !== null && old !== undefined };
  if (op.op === 'set_lifecycle') return { label, oldText: LIFE[cur?.lifecycle ?? 'active']!, newText: LIFE[String(op.value)] ?? String(op.value), cut: true };
  if (op.op === 'add_alternate') return { label, oldText: val(f, old), newText: `Also: ${val(f, op.value)}`, cut: false };
  if (op.op === 'add_record') return { label, oldText: '—', newText: op.record?.name.value ?? 'New place', cut: false };
  return { label, oldText: val(f, old), newText: `Didn’t work: ${op.note ?? ''}`, cut: false };
}

/** Operations are judged one at a time, so a bad one never takes the good ones down with it. */
export function reviewChangeSet(json: unknown, meta: AirportMeta | null, records: Record<string, AirportRecord>): Review {
  const j = (json ?? {}) as Partial<ChangeSet> & Record<string, unknown>;
  const ops = Array.isArray(j.ops) ? j.ops : [];
  const shell = parseChangeSet({ ...j, ops: [] });
  const fatal = [...shell.notices, ...(Array.isArray(j.ops) ? [] : parseChangeSet(json).notices.filter((n) => n.where === '/ops'))];
  const review: Review = { airport: String(j.airport ?? ''), author: String((j.author as { name?: string })?.name ?? 'unknown').slice(0, 60), created: String(j.created ?? ''), stillDue: typeof j.still_due === 'number' ? j.still_due : null, items: [], fatal, changeSet: null };
  if (!shell.changeSet) return review;
  const head = shell.changeSet;
  const over = changeSetNotices({ ...head, ops: ops.filter((o): o is ChangeOp => !!o && typeof o === 'object' && typeof (o as ChangeOp).record_id === 'string') }, meta, records).filter((n) => ['E_AIRPORT_UNKNOWN', 'E_TOO_MANY_RECORDS'].includes(n.code));
  review.fatal.push(...over);
  ops.forEach((raw, index) => {
    const one = parseChangeSet({ ...head, ops: [raw] });
    const op = one.changeSet?.ops[0] ?? null;
    const bad = raw as Partial<ChangeOp> | null;
    if (!op) {
      const missing = bad?.evidence && !(bad.evidence as { quote?: unknown }).quote;
      const label = typeof bad?.record_id === 'string' ? describe({ op: 'confirm', record_id: bad.record_id, field: typeof bad.field === 'string' ? bad.field : undefined }, records[bad.record_id]).label : `Operation ${index + 1}`;
      review.items.push({ index, op: null, label, oldText: '—', newText: '', cut: false, host: '', quote: null, disputed: false, warnings: [], errors: missing ? [{ code: 'E_EVIDENCE_MISSING_QUOTE', level: 'error', where: `/ops/${index}`, message: 'no quote given, so it was not applied.' }] : one.notices });
      return;
    }
    const notices = changeSetNotices({ ...head, ops: [op] }, meta, records).filter((n) => !['E_AIRPORT_UNKNOWN'].includes(n.code)).map((n) => ({ ...n, where: n.where.replace('/ops/0', `/ops/${index}`) }));
    review.items.push({ index, op, ...describe(op, records[op.record_id]), host: host(op.evidence?.url), quote: op.evidence ? quoteFound(op.evidence) : null, disputed: (op.op === 'confirm' || op.op === 'set') && records[op.record_id]?.claims[op.field ?? '']?.status === 'disputed', errors: notices.filter((n) => n.level === 'error'), warnings: notices.filter((n) => n.level === 'warning') });
  });
  review.changeSet = { ...head, ops: review.items.filter((i) => i.op && !i.errors.length).map((i) => i.op!) };
  return review;
}
/** A quote that could not be checked, or a claim that is already disputed, starts as "keep mine". */
export const defaultTake = (i: ReviewItem): 'mine' | 'theirs' => (i.errors.length || i.disputed || (i.op?.evidence && i.quote !== true) || i.op?.op === 'report_failure' ? 'mine' : 'theirs');
export const editsFrom = (r: Review, take: Record<number, 'mine' | 'theirs'>, base: Record<string, AirportRecord>, now: Date): OverlayEdit[] =>
  r.items.filter((i) => i.op && !i.errors.length && take[i.index] === 'theirs').map((i) => makeEdit(i.op!, base[i.op!.record_id], 'agent', r.author, now));
export const accepted = (r: Review, take: Record<number, 'mine' | 'theirs'>): ChangeSet | null => r.changeSet && { ...r.changeSet, ops: r.items.filter((i) => i.op && !i.errors.length && take[i.index] === 'theirs').map((i) => i.op!) };
export const rejectText = (i: ReviewItem): string => `${i.label.replace(' · ', ' ')}: ${i.errors[0]!.message.charAt(0).toLowerCase()}${i.errors[0]!.message.slice(1).replace(/\.$/, '')}${/applied/.test(i.errors[0]!.message) ? '' : ', so it was not applied'}.`;
