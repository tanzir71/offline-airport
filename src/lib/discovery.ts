import { quickHash, stable } from './hash';
import { publicKey, sign, verify } from './keys';
import { cleanDeep, hasHidden, hasHtml, ON_SITE, privateNetwork, strings } from './checks';
import { CATEGORIES, type AirportRecord, type Category, type ChangeOp, type Claim, type Evidence, type Json } from './types';

/** Something the traveller found. Dated to the month and signed by this device's key. */
export interface Discovery {
  id: string;
  schema: 'discovery/v1';
  airport: string;
  category: Category;
  month: string;
  title: string;
  note: string;
  where: DiscoveryWhere;
  op: ChangeOp | null;
  wifi?: { ssid: string; sharing: 'posted' | 'customer'; password?: string };
  key: string;
  sig: string;
  state: 'waiting' | 'opened';
  /** Local only: never exported, never in the signed body. */
  local?: { photo?: Blob };
}
export interface DiscoveryWhere { level: string | null; side: 'airside' | 'landside' | null; near: string | null; terminal: string | null }
export type PublicDiscovery = Omit<Discovery, 'state' | 'local'>;
type Unsigned = Omit<PublicDiscovery, 'key' | 'sig'>;

export const monthOf = (now: Date) => now.toISOString().slice(0, 7);
/** The first of the month: no discovery carries an exact day. */
const monthStamp = (month: string) => `${month}-01T00:00:00Z`;
export const slug = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '') || 'place';

export function seenOnSite(quote: string, month: string): Evidence {
  const q = quote.slice(0, 300);
  return { url: ON_SITE, archived_url: null, archive_status: 'not_archived', retrieved_at: monthStamp(month), quote: q, quote_lang: 'en', snippet: q, method: 'on_site_observation', verifier: { kind: 'person', name: 'traveller' } };
}

export interface WifiInput { ssid: string; password: string; sharing: 'posted' | 'customer' | 'personal' }
export interface DraftInput { airport: string; category: Category; title: string; note: string; where: DiscoveryWhere; wifi?: WifiInput }
export class RefusedError extends Error {}

/**
 * Wi-Fi rules: "posted" lets the value through, "customer" keeps only the method, "personal" is refused.
 * Nothing per-user is ever written anywhere.
 */
export function draft(i: DraftInput, records: Record<string, AirportRecord>, now: Date, id: string): Unsigned {
  const month = monthOf(now);
  const c = cleanDeep(i);
  const title = c.title.trim();
  if (!title) throw new RefusedError('Give it a name first.');
  if (c.wifi && (c.wifi.sharing === 'personal' || privateNetwork(title))) throw new RefusedError('Personal and staff networks are never stored or shared.');
  const posted = c.wifi?.sharing === 'posted' && c.wifi.password ? c.wifi.password : undefined;
  const wifi = c.wifi ? { ssid: title, sharing: c.wifi.sharing as 'posted' | 'customer', ...(posted ? { password: posted } : {}) } : undefined;

  const same = Object.values(records).find((r) => r.category === c.category && (c.category === 'wifi_network' ? r.claims.ssid?.value === title : r.name.value.toLowerCase() === title.toLowerCase()));
  const base = { id, schema: 'discovery/v1' as const, airport: c.airport, category: c.category, month, title, note: c.note.trim(), where: c.where };
  if (same && !posted) {
    const field = c.category === 'wifi_network' ? 'ssid' : 'existence';
    const ev = seenOnSite(`Seen on site: ${title}`, month);
    const prev = same.claims[field]?.check_date;
    // A record already checked later this month is left alone; the report still goes out as a note.
    const op: ChangeOp | null = prev && prev > ev.retrieved_at.slice(0, 10) ? null : { op: 'confirm', record_id: same.id, field, evidence: ev };
    return { ...base, op, ...(wifi ? { wifi } : {}) };
  }
  let recordId = `${c.airport}:${c.category}:${slug(title)}`;
  if (records[recordId]) recordId = `${recordId}-${quickHash([title, c.where]).slice(0, 4)}`;
  const quote = `Seen on site: ${title}${c.note ? `. ${c.note}` : ''}`;
  const ev = seenOnSite(quote, month);
  const claim = (value: Json): Claim => ({ value, rank: 'preferred', status: 'verified', check_date: ev.retrieved_at.slice(0, 10), evidence: ['ev1'] });
  const claims: Record<string, Claim> = { existence: claim(true) };
  if (c.note) claims.summary = claim(c.note.trim());
  if (wifi) {
    claims.ssid = claim(title);
    claims.password = posted
      ? { ...claim(posted), scope: 'public_posted', credential_source: ['venue_sign'], expected_rotation: 'unknown' }
      : { value: null, scope: wifi.sharing === 'customer' ? 'customer' : 'none', credential_source: wifi.sharing === 'customer' ? ['ask_staff'] : [], status: 'not_applicable', check_date: null, evidence: [] };
    if (!claims.summary) claims.summary = claim(posted ? 'Password posted by the venue' : wifi.sharing === 'customer' ? 'For customers. Ask the venue' : 'Open network');
  }
  const record: AirportRecord = {
    id: recordId, airport: c.airport, category: c.category, lifecycle: 'active', name: { value: title, lang: 'und' },
    location: { terminal: c.where.terminal, level: c.where.level, side: c.where.side, near: c.where.near, zone_text: null, geo: null, confidence: 'low' },
    claims, evidence: { ev1: ev },
  };
  return { ...base, op: { op: 'add_record', record_id: recordId, record }, ...(wifi ? { wifi } : {}) };
}

/** What leaves this device is dated to the month. Your own copy keeps the day, so freshness counts from when you saw it. */
export function localOp(op: ChangeOp, now: Date): ChangeOp {
  const at = now.toISOString();
  const day = (ev: Evidence): Evidence => (ev.url === ON_SITE ? { ...ev, retrieved_at: at } : ev);
  const c = structuredClone(op);
  if (c.evidence) c.evidence = day(c.evidence);
  if (c.record) {
    c.record.evidence = Object.fromEntries(Object.entries(c.record.evidence).map(([k, e]) => [k, day(e)]));
    for (const x of Object.values(c.record.claims)) if (x.check_date) x.check_date = at.slice(0, 10);
  }
  return c;
}

/** A one-tap report on something already in the data. */
export function draftOp(r: AirportRecord, op: ChangeOp, title: string, note: string, now: Date, id: string): Unsigned {
  const l = r.location;
  return cleanDeep({ id, schema: 'discovery/v1' as const, airport: r.airport, category: r.category, month: monthOf(now), title, note, where: { level: l.level, side: l.side === 'both' ? null : l.side, near: l.near, terminal: l.terminal }, op });
}

export const body = (d: Unsigned | PublicDiscovery | Discovery): string => {
  const { id, schema, airport, category, month, title, note, where, op, wifi } = d;
  return stable({ id, schema, airport, category, month, title, note, where, op, wifi });
};
export async function signed(u: Unsigned): Promise<Discovery> {
  const key = await publicKey();
  return { ...u, key, sig: await sign(`${key}.${body(u)}`), state: 'waiting' };
}
export const verifyDiscovery = (d: PublicDiscovery) => verify(d.key, d.sig, `${d.key}.${body(d)}`);
export const publicOf = (d: Discovery): PublicDiscovery => { const { state: _s, local: _l, ...rest } = d; return rest; };

export interface SharePayload { v: 1; d: PublicDiscovery[] }
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const orNull = (v: unknown, max: number) => v === null || str(v, max);
/** Checks a payload from a link or QR. It came from a stranger until proven otherwise. */
export function parsePayload(v: unknown): PublicDiscovery[] {
  const p = v as SharePayload;
  if (!p || p.v !== 1 || !Array.isArray(p.d) || !p.d.length || p.d.length > 25) throw new Error('This link holds nothing this app can read.');
  return p.d.map((d) => {
    const w = d?.where as unknown as Record<string, unknown>;
    const ok = d && d.schema === 'discovery/v1' && str(d.id, 40) && /^[0-9a-f-]{8,40}$/.test(d.id) && /^[A-Z]{3}$/.test(d.airport) && CATEGORIES.includes(d.category) && /^\d{4}-\d{2}$/.test(d.month) &&
      str(d.title, 120) && d.title && str(d.note, 500) && w && orNull(w.level, 12) && orNull(w.near, 60) && orNull(w.terminal, 20) && [null, 'airside', 'landside'].includes(w.side as never) && str(d.key, 64) && str(d.sig, 128) &&
      (d.op === null || (typeof d.op === 'object' && str(d.op.record_id, 120) && d.op.record_id.startsWith(`${d.airport}:`))) &&
      (d.wifi === undefined || (str(d.wifi.ssid, 64) && !privateNetwork(d.wifi.ssid) && ['posted', 'customer'].includes(d.wifi.sharing) && (d.wifi.password === undefined || (d.wifi.sharing === 'posted' && str(d.wifi.password, 64)))));
    if (!ok) throw new Error('This link holds nothing this app can read.');
    for (const [, s] of strings(d)) if (hasHidden(s) || hasHtml(s)) throw new Error('This link contains hidden characters and was refused.');
    const { id, schema, airport, category, month, title, note, where, op, wifi, key, sig } = d;
    return { id, schema, airport, category, month, title, note, where, op, ...(wifi ? { wifi } : {}), key, sig };
  });
}
