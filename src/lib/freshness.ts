import type { AirportRecord, Claim, Evidence, EvidenceMethod, TtlTable } from './types';

export type FreshStatus = 'verified' | 'aging' | 'stale' | 'unverified' | 'disputed';
export interface Fresh { status: FreshStatus; ageDays: number | null; ttl: number; label: string }

const DAY = 86_400_000;

export function ttlFor(ttl: TtlTable, category: string, field: string): number {
  const cat = ttl[category] ?? {};
  const any = ttl['*'] ?? {};
  return cat[field] ?? cat['*'] ?? any[field] ?? any['*'] ?? 365;
}

/** Whole calendar days between a YYYY-MM-DD check date and now (UTC dates, so the answer never depends on the hour). */
export function ageInDays(checkDate: string, now: Date): number {
  const from = Date.parse(`${checkDate.slice(0, 10)}T00:00:00Z`);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((today - from) / DAY));
}

export function isDisputed(claim: Claim): boolean {
  return claim.status === 'disputed' || !!claim.alternates?.some((a) => a.rank !== 'deprecated');
}

/**
 * status = f(check_date, ttl[category][field], disputes).
 * Returns null for not_applicable claims, which carry no freshness. A fact copied from the map says when it was mapped,
 * since nobody here checked it: "Mapped 2 y ago", not "Checked 2 y ago".
 */
export function freshness(claim: Claim, ttlDays: number, now: Date, disputedLabel = 'Sources disagree', verb: Verb = 'Checked'): Fresh | null {
  if (claim.status === 'not_applicable') return null;
  const ageDays = claim.check_date ? ageInDays(claim.check_date, now) : null;
  const base = { ageDays, ttl: ttlDays };
  if (isDisputed(claim)) return { ...base, status: 'disputed', label: disputedLabel };
  if (ageDays === null || claim.status === 'unverified') return { ...base, status: 'unverified', label: 'Unverified' };
  if (ageDays > ttlDays) return { ...base, status: 'stale', label: verb === 'Mapped' ? `Stale · mapped ${span(ageDays)} ago` : `Stale · ${span(ageDays)}` };
  return { ...base, status: ageDays > ttlDays / 2 ? 'aging' : 'verified', label: checkedLabel(ageDays, verb) };
}

function span(days: number): string {
  if (days < 60) return `${days} d`;
  if (days < 730) return `${Math.round(days / 30.4)} mo`;
  return `${Math.round(days / 365)} y`;
}
export type Verb = 'Checked' | 'Mapped';
/** Whether a claim rests on a copy of the map rather than on someone checking it. */
export const verbFor = (r: Pick<AirportRecord, 'evidence'>, claim: Claim): Verb => (['osm', 'overture'].includes(r.evidence[claim.evidence[0] ?? '']?.method ?? '') ? 'Mapped' : 'Checked');
function checkedLabel(days: number, verb: Verb): string {
  if (days === 0) return `${verb} today`;
  if (days > 365) return `${verb} ${span(days)} ago`;
  return `${verb} ${days} d ago`;
}

const WORST: FreshStatus[] = ['verified', 'aging', 'unverified', 'stale', 'disputed'];
export function worst(list: (Fresh | null)[]): Fresh | null {
  let out: Fresh | null = null;
  for (const f of list) {
    if (!f) continue;
    if (!out || WORST.indexOf(f.status) > WORST.indexOf(out.status) ||
      (f.status === out.status && (f.ageDays ?? 0) > (out.ageDays ?? 0))) out = f;
  }
  return out;
}

/** The claim a list row's pill stands for, per category. */
export const KEY_FIELD: Record<string, string> = {
  atm: 'existence', sim_kiosk: 'hours', toilet: 'existence', taxi: 'existence', metro: 'last_departure', bus: 'last_departure',
  currency_exchange: 'existence', prayer_room: 'hours', restaurant: 'hours', water: 'working', wifi_network: 'ssid',
  lounge: 'hours', shower: 'existence', pharmacy: 'hours', luggage_storage: 'hours', charging: 'existence', rest_zone: 'overnight_rules',
};

export function recordFreshness(r: AirportRecord, ttl: TtlTable, now: Date): (Fresh & { field: string }) | null {
  const field = r.claims[KEY_FIELD[r.category] ?? 'existence'] ? KEY_FIELD[r.category]! : Object.keys(r.claims)[0];
  const claim = field ? r.claims[field] : undefined;
  if (!field || !claim) return null;
  const f = freshness(claim, ttlFor(ttl, r.category, field), now, undefined, verbFor(r, claim));
  return f && { ...f, field };
}

export type PackStatus = 'verified' | 'aging' | 'stale' | 'unverified';
export interface PackHealth { status: PackStatus; word: string; label: string }
const WORDS: Record<PackStatus, string> = { verified: 'VERIFIED', aging: 'AGING', stale: 'STALE', unverified: 'MAP ONLY' };

/**
 * What the arrival board says about a pack. It judges the facts the arrival card rests on, not every place in the pack:
 * a restaurant last mapped two years ago says nothing about tonight's last train. A dispute shows on its own step, so only
 * age counts here. A pack with no checked card has places from the map only. A pack not refreshed for weeks ages on its own.
 */
export function packStatus(card: { claim: Claim; ttl: number }[], packDays: number, now: Date): PackHealth {
  const out = (status: PackStatus, label: string): PackHealth => ({ status, word: WORDS[status], label });
  if (packDays > 60) return out('stale', `Pack checked ${packDays} d ago`);
  if (!card.length) return out('unverified', 'Arrival card not checked yet');
  const ages = card.map(({ claim, ttl }) => ({ ttl, age: claim.check_date && claim.status !== 'unverified' ? ageInDays(claim.check_date, now) : null }));
  const oldest = Math.max(...ages.map((a) => a.age ?? 0));
  const said = ages.some((a) => a.age === null) ? 'Arrival card partly checked' : oldest === 0 ? 'Arrival card checked today' : `Arrival card checked ${span(oldest)} ago`;
  if (ages.some((a) => a.age !== null && a.age > a.ttl)) return out('stale', said);
  if (packDays > 21) return out('aging', `Pack checked ${packDays} d ago`);
  if (ages.some((a) => a.age === null || a.age > a.ttl / 2)) return out('aging', said);
  return out('verified', said);
}

/** The colour for "61% of facts fresh": the same cut-offs the whole pack was judged by. */
export const shareStatus = (pct: number): FreshStatus => (pct >= 75 ? 'verified' : pct >= 40 ? 'aging' : 'stale');

/** Share of dated facts still within their TTL, for "88% of key facts fresh". */
export function freshShare(records: Iterable<AirportRecord>, ttl: TtlTable, now: Date): { pct: number; status: FreshStatus } {
  let fresh = 0, total = 0;
  for (const r of records) {
    if (r.lifecycle === 'closed') continue;
    for (const [field, claim] of Object.entries(r.claims)) {
      const f = freshness(claim, ttlFor(ttl, r.category, field), now);
      if (!f) continue;
      total++;
      if (f.status === 'verified') fresh++;
    }
  }
  const pct = total ? Math.round((fresh / total) * 100) : 0;
  return { pct, status: pct >= 75 ? 'verified' : pct >= 50 ? 'aging' : 'stale' };
}

const BASE: Record<EvidenceMethod, number> = {
  on_site_observation: 0.9, official_site: 0.9, official_app: 0.85, airline_or_operator: 0.8, osm: 0.7, overture: 0.6, wikidata: 0.6,
  user_report: 0.5, third_party_review: 0.5, forum_or_social: 0.3,
};

/** base × 0.5^(age / TTL). The app, CI and agents compute the same number. */
export function confidence(ev: Evidence, ttlDays: number, now: Date): number {
  const age = ageInDays(ev.retrieved_at, now);
  return BASE[ev.method] * 0.5 ** (age / ttlDays);
}
export const baseConfidence = (m: EvidenceMethod) => BASE[m];
