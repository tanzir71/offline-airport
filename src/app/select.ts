/* Questions the screens ask of the store. */
import { freshness, packStatus, ttlFor, verbFor, type Fresh, type PackHealth } from '../lib/freshness';
import type { MergedRecord } from '../lib/overlay';
import type { SavedPack, Trip } from '../lib/db';
import { airportNow, openAt, span } from '../lib/time';
import type { AirportRecord, ArrivalStep, Claim, FieldRef } from '../lib/types';
import type { FlapTone } from '../components/Board';
import type { FreshnessProps, FreshStatus } from '../components/Freshness';
import { set, TTL, type State } from './state';

const ORDER: Record<FreshStatus, number> = { disputed: 0, stale: 1, unverified: 2, aging: 3, verified: 4 };
export interface FieldFresh extends Fresh { id: string; field: string }

export function claimFresh(r: AirportRecord | undefined, field: string, now: Date, label?: string): FieldFresh | null {
  const c = r?.claims[field];
  if (!r || !c) return null;
  const f = freshness(c, ttlFor(TTL, r.category, field), now, label, verbFor(r, c));
  return f && { ...f, id: r.id, field };
}
export const worst = (list: (FieldFresh | null)[]): FieldFresh | null => list.filter((f): f is FieldFresh => !!f).sort((a, b) => ORDER[a.status] - ORDER[b.status])[0] ?? null;

export const openEvidence = (id: string, field: string) => set({ sheet: { kind: 'evidence', id, field } });
export const pill = (f: FieldFresh | null): FreshnessProps | undefined => (f ? { status: f.status, label: f.label, onOpen: () => openEvidence(f.id, f.field) } : undefined);

/** One pill per place: a dispute wins, then whatever the summary rests on. */
export function placeFresh(r: AirportRecord, now: Date): FieldFresh | null {
  const disputed = Object.keys(r.claims).find((k) => r.claims[k]!.status === 'disputed' || r.claims[k]!.alternates?.length);
  if (disputed) return claimFresh(r, disputed, now, disputed === 'ssid' ? 'Network name disputed' : disputed === 'hours' ? 'Hours disputed' : undefined);
  return claimFresh(r, r.claims.summary ? 'summary' : r.category === 'wifi_network' ? 'ssid' : 'existence', now);
}
export const summaryOf = (r: AirportRecord): string => (typeof r.claims.summary?.value === 'string' ? r.claims.summary.value : typeof r.claims.hours?.value === 'string' ? `Open ${r.claims.hours.value}` : '');
/** The line under a place's name in a list: the local name first ("江北机场 · Open 24 h"), since that is what the sign says.
    With no summary, who runs it tells two stations of one name apart ("London Underground", "National Rail"). */
export const rowMeta = (r: AirportRecord): string => {
  const s = summaryOf(r), op = typeof r.claims.operator?.value === 'string' ? r.claims.operator.value : '';
  return [r.name.local, s ? (s === r.name.value ? '' : s) : r.name.value.includes(op) ? '' : op].filter(Boolean).join(' · ');
};
export const refFresh = (s: State, refs: FieldRef[], now: Date, label?: string): FieldFresh | null => worst(refs.map((f) => claimFresh(s.records[f.record_id.slice(0, 3)]?.[f.record_id], f.field, now, label)));
export const stepFresh = (s: State, step: ArrivalStep, now: Date) => refFresh(s, step.refs, now, step.disputed_label);
export const valueOf = (s: State, ref: FieldRef): Claim | undefined => s.records[ref.record_id.slice(0, 3)]?.[ref.record_id]?.claims[ref.field];

export const active = (s: State, iata: string): MergedRecord[] => Object.values(s.records[iata] ?? {}).filter((r) => r.lifecycle === 'active');

/** Share of saved facts that are inside the first half of their time-to-live and undisputed. */
export function factsFresh(s: State, iata: string, now: Date): number {
  let n = 0, ok = 0;
  for (const r of active(s, iata)) for (const f of Object.keys(r.claims)) {
    const x = claimFresh(r, f, now);
    if (x) { n++; if (x.status === 'verified') ok++; }
  }
  return n ? Math.round((ok / n) * 100) : 0;
}
/** The facts the arrival card rests on: every step's refs, and the last train the board counts down to. */
export function cardFacts(s: State, iata: string): FieldRef[] {
  const m = metaOf(s, iata);
  return m?.arrival_card ? [...m.arrival_card.steps.flatMap((st) => st.refs), ...(m.night_plan?.last_train ? [m.night_plan.last_train.ref] : [])] : [];
}
/** The arrival board's word for a pack: as good as its arrival card, and no better than its last check. */
export function packHealth(s: State, p: SavedPack, now: Date): PackHealth {
  const days = Math.floor((now.getTime() - Date.parse(p.verified_at)) / 86_400_000);
  const card = cardFacts(s, p.iata).flatMap((f) => {
    const r = s.records[p.iata]?.[f.record_id], claim = r?.claims[f.field];
    return r && claim ? [{ claim, ttl: ttlFor(TTL, r.category, f.field) }] : [];
  });
  return packStatus(card, days, now);
}

export function metaOf(s: State, iata: string | null | undefined) { return iata ? s.packs[iata]?.meta ?? null : null; }
export const airportName = (s: State, iata: string) => s.packs[iata]?.meta.name ?? s.index?.airports.find((a) => a.iata === iata)?.name ?? iata;
export const tzOf = (s: State, iata: string) => s.packs[iata]?.meta.tz ?? s.index?.airports.find((a) => a.iata === iata)?.tz ?? 'UTC';

/** Trips that have not been over for more than half a day, soonest first, judged by the airport's own clock. */
export function upcoming(s: State, now: Date): Trip[] {
  const cut = new Date(now.getTime() - 12 * 3_600_000);
  return s.trips.filter((t) => { const a = airportNow(tzOf(s, t.iata), cut); return `${t.date}${t.time}` >= `${a.ymd}${a.hm}`; });
}
export const tripFor = (s: State, iata: string, now: Date): Trip | undefined => upcoming(s, now).find((t) => t.iata === iata) ?? s.trips.filter((t) => t.iata === iata).at(-1);
/** The airport the app should show when none is named. */
export function currentAirport(s: State, now: Date): string | null {
  const next = upcoming(s, now).find((t) => s.packs[t.iata]);
  return (s.settings.airport && s.packs[s.settings.airport] ? s.settings.airport : null) ?? next?.iata ?? Object.keys(s.packs).sort()[0] ?? null;
}

export function lastTrain(s: State, iata: string): { hm: string; line: string; allow: number; ref: FieldRef } | null {
  const lt = metaOf(s, iata)?.night_plan?.last_train;
  const v = lt && valueOf(s, lt.ref)?.value;
  return lt && typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? { hm: v, line: lt.line, allow: lt.allow_minutes, ref: lt.ref } : null;
}
export const inWords = (min: number) => (min > 0 ? `in ${span(min)}` : 'has left');

export type Filter = 'all' | 'free' | 'landside' | 'airside' | 'open' | 'stepfree';
export const FILTERS: [Filter, string][] = [['all', 'All'], ['free', 'Free'], ['landside', 'Landside'], ['airside', 'Airside'], ['open', 'Open now'], ['stepfree', 'Step-free']];
const FREE = new Set(['toilet', 'water', 'prayer_room', 'wifi_network', 'charging', 'rest_zone']);
export function passes(r: AirportRecord, f: Filter, minutes: number): boolean {
  if (f === 'landside' || f === 'airside') return r.location.side === f || r.location.side === 'both';
  if (f === 'free') return r.claims.cost ? r.claims.cost.value === 'free' : FREE.has(r.category);
  if (f === 'open') { const h = r.claims.hours?.value; return typeof h === 'string' ? openAt(h, minutes) === true : ['toilet', 'water', 'charging', 'wifi_network'].includes(r.category); }
  if (f === 'stepfree') { const v = r.claims.step_free?.value; return typeof v === 'string' ? /^yes/i.test(v) : v === true; }
  return true;
}

/** The colour of a pack's word on the split-flap board. A pack with places from the map only is dim, not red. */
export const BOARD_TONE: Record<PackHealth['status'], FlapTone> = { verified: 'green', aging: 'amber', stale: 'red', unverified: 'dim' };
