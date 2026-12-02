/* Checks shared by CI (scripts/validate.ts) and the app (change-set review). No dependencies, no code generation, so it runs under the CSP. */
import { CATEGORIES, OPS, type AirportMeta, type AirportRecord, type ChangeOp, type ChangeSet, type Evidence, type Json } from './types';

export interface Notice { code: string; level: 'error' | 'warning'; where: string; message: string }
const E = (code: string, where: string, message: string): Notice => ({ code, level: 'error', where, message });
const W = (code: string, where: string, message: string): Notice => ({ code, level: 'warning', where, message });

export const MAX_RECORDS = 25;
export const MAX_QUOTE = 300;
/** Used as the URL when the source is a person standing there. */
export const ON_SITE = 'oa:on-site';

/* Zero-width, bidi controls, soft hyphen, BOM, tag characters and C0/C1 controls (tab and newline are fine). */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu;
const TAG = /<\/?[a-z!][^>]*>/gi;

export function hasHidden(s: string): boolean { HIDDEN.lastIndex = 0; return HIDDEN.test(s); }
/** Drops the characters hasHidden flags, such as the bidi isolates some map names carry. */
export function stripHidden(s: string): string { return s.replace(HIDDEN, ''); }
export function hasHtml(s: string): boolean { TAG.lastIndex = 0; return TAG.test(s); }
export function cleanText(s: string): string { return s.replace(HIDDEN, '').replace(TAG, ''); }
export function cleanDeep<T>(v: T): T {
  if (typeof v === 'string') return cleanText(v) as T;
  if (Array.isArray(v)) return v.map(cleanDeep) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanDeep(x)])) as T;
  return v;
}
export function* strings(v: unknown, path = ''): Generator<[string, string]> {
  if (typeof v === 'string') yield [path, v];
  else if (Array.isArray(v)) for (const [i, x] of v.entries()) yield* strings(x, `${path}/${i}`);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) yield* strings(x, `${path}/${k}`);
}
export function textNotices(where: string, v: unknown): Notice[] {
  const out: Notice[] = [];
  for (const [p, s] of strings(v)) {
    if (hasHidden(s)) out.push(E('E_TEXT_HIDDEN_CHARS', where + p, 'Contains zero-width, bidi or control characters'));
    if (hasHtml(s)) out.push(E('E_TEXT_HTML', where + p, 'Contains HTML'));
  }
  return out;
}

const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
/** The quote must appear in the cached source text after whitespace and Unicode normalisation. */
export function quoteFound(ev: Evidence): boolean | null {
  if (!ev.quote || !ev.snippet) return null;
  return norm(ev.snippet).includes(norm(ev.quote));
}

const GATE = /^(?:Gate )?([A-Z]?)(\d{1,3})[A-Z]?$/;
export function gateKnown(near: string, meta: AirportMeta): boolean | null {
  const m = GATE.exec(near);
  if (!m) return null;
  const [, letter, num] = m;
  return meta.gates.some((g) => {
    const r = /^([A-Z]?)(\d+)-([A-Z]?)(\d+)$/.exec(g);
    return !!r && r[1] === letter && Number(num) >= Number(r[2]) && Number(num) <= Number(r[4]);
  });
}

const ARCHIVE = /^https:\/\/web\.archive\.org\/web\/\d{4,14}[a-z_]*\/https?:\/\//;
export function evidenceNotices(where: string, ev: Evidence): Notice[] {
  const out: Notice[] = [];
  if (!ev.quote) out.push(E('E_EVIDENCE_MISSING_QUOTE', where, 'Evidence has no quote'));
  else if (ev.quote.length > MAX_QUOTE) out.push(E('E_EVIDENCE_QUOTE_TOO_LONG', where, `Quote is over ${MAX_QUOTE} characters`));
  if (ev.url === ON_SITE ? ev.method !== 'on_site_observation' : !/^https?:\/\//.test(ev.url)) out.push(E('E_EVIDENCE_URL', where, 'Evidence URL must be http or https, or oa:on-site for something seen on site'));
  if (ev.archived_url && !ARCHIVE.test(ev.archived_url)) out.push(E('E_EVIDENCE_ARCHIVE_URL', where, 'archived_url is not a Wayback snapshot'));
  if (Number.isNaN(Date.parse(ev.retrieved_at))) out.push(E('E_EVIDENCE_RETRIEVED_AT', where, 'retrieved_at is not a date'));
  if (quoteFound(ev) === false) out.push(E('E_QUOTE_NOT_IN_SOURCE', where, 'The quote is not in the saved source text'));
  if (ev.quote && !ev.snippet && !ev.archived_url) out.push(W('W_QUOTE_UNCHECKED', where, 'No saved source to check the quote against'));
  return out;
}

export function locationNotices(r: AirportRecord, meta: AirportMeta): Notice[] {
  const out: Notice[] = [];
  const l = r.location;
  if (l.terminal && !meta.terminals.includes(l.terminal)) out.push(E('E_LOCATION_TERMINAL', r.id, `Unknown terminal ${l.terminal}`));
  if (l.level && !meta.levels.includes(l.level)) out.push(E('E_LOCATION_LEVEL', r.id, `Unknown level ${l.level}`));
  if (l.near) {
    const known = gateKnown(l.near, meta);
    if (known === false) out.push(E('E_LOCATION_GATE', r.id, `Unknown gate ${l.near}`));
    if (known !== null && l.side !== 'airside') out.push(E('E_LOCATION_GATE_LANDSIDE', r.id, 'A gate implies airside'));
  }
  if (l.geo) {
    const [w, s, e, n] = meta.bbox;
    if (l.geo.lon < w || l.geo.lon > e || l.geo.lat < s || l.geo.lat > n) out.push(E('E_GEO_OUTSIDE', r.id, 'Coordinates are outside the airport boundary'));
  }
  return out;
}

export function recordNotices(r: AirportRecord, meta: AirportMeta): Notice[] {
  const out: Notice[] = [];
  if (r.airport !== meta.iata || !r.id.startsWith(`${meta.iata}:${r.category}:`)) out.push(E('E_ID_MISMATCH', r.id, 'ID, airport and category do not match'));
  out.push(...locationNotices(r, meta));
  for (const [field, c] of Object.entries(r.claims)) {
    const at = `${r.id}#${field}`;
    const refs = [...c.evidence, ...(c.alternates ?? []).flatMap((a) => a.evidence)];
    for (const k of refs) if (!r.evidence[k]) out.push(E('E_EVIDENCE_DANGLING', at, `Evidence ${k} does not exist`));
    if ((c.status === 'verified' || c.status === 'disputed') && !c.evidence.length) out.push(E('E_CLAIM_NO_EVIDENCE', at, 'A checked claim needs evidence'));
    if (c.status === 'disputed' && !c.alternates?.length) out.push(E('E_DISPUTE_NO_ALTERNATE', at, 'A disputed claim needs an alternate value'));
    if (c.status === 'unverified' && c.check_date) out.push(W('W_UNVERIFIED_WITH_DATE', at, 'An unverified claim has a check date'));
    if (field === 'password') out.push(...passwordNotices(at, c));
    if (field === 'ssid') for (const v of [c.value, ...(c.alternates ?? []).map((a) => a.value)]) out.push(...ssidNotices(at, v));
  }
  for (const [k, ev] of Object.entries(r.evidence)) out.push(...evidenceNotices(`${r.id}@${k}`, ev));
  out.push(...textNotices(r.id, r));
  return out;
}

/** Published data may hold a wifi password only when the venue posts it publicly. */
export function passwordNotices(at: string, c: { value: Json; scope?: string; evidence: string[] }): Notice[] {
  if (c.value === null || c.value === undefined) return [];
  if (c.scope !== 'public_posted') return [E('E_PASSWORD_NOT_POSTED', at, 'Only passwords the venue posts publicly may be stored')];
  if (!c.evidence.length) return [E('E_PASSWORD_NO_EVIDENCE', at, 'A posted password needs evidence of the sign')];
  return [];
}

const HOTSPOT = /iphone|ipad|androidap|^direct-|^(galaxy|redmi|huawei|pixel|oneplus|oppo|vivo)[ _-]?[a-z]?\d|hotspot|mi ?phone/i;
const STAFF = /(^|[^a-z])(staff|crew|employees?|personnel|personel|corporate|internal|backoffice|ops|pos|iot|cctv)([^a-z]|$)/i;
/** Staff, operations and personal hotspot networks are never stored, not even their names. */
export const privateNetwork = (ssid: string): boolean => HOTSPOT.test(ssid) || STAFF.test(ssid);
export const ssidNotices = (at: string, v: Json | undefined): Notice[] => (typeof v === 'string' && privateNetwork(v) ? [E('E_WIFI_PRIVATE_NETWORK', at, 'Staff networks and personal hotspots are never stored')] : []);

/* ---- change sets ---- */
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = new RegExp(`^[A-Z]{3}:(${CATEGORIES.join('|')}):[a-z0-9]+(-[a-z0-9]+)*$`);
const SET_LIFECYCLE = ['active', 'closed', 'moved'];

/** Structural validation of untrusted JSON, equivalent to schema/changeset.schema.json. */
export function parseChangeSet(json: unknown): { changeSet: ChangeSet | null; notices: Notice[] } {
  const out: Notice[] = [];
  const bad = (where: string, message: string) => out.push(E('E_SCHEMA', where, message));
  if (!isObj(json)) return { changeSet: null, notices: [E('E_SCHEMA', '', 'Not a JSON object')] };
  if (json.schema !== 'changeset/v1') bad('/schema', 'schema must be "changeset/v1"');
  if (typeof json.airport !== 'string' || !/^[A-Z]{3}$/.test(json.airport)) bad('/airport', 'airport must be an IATA code');
  if (typeof json.created !== 'string' || Number.isNaN(Date.parse(json.created))) bad('/created', 'created must be a date-time');
  if (!isObj(json.author) || !['agent', 'person', 'crowd'].includes(String(json.author.kind)) || typeof json.author.name !== 'string') bad('/author', 'author needs kind and name');
  for (const k of Object.keys(json)) if (!['schema', 'airport', 'created', 'author', 'base', 'still_due', 'ops', 'attempts'].includes(k)) bad(`/${k}`, 'unknown property');
  if (json.still_due !== undefined && !(Number.isInteger(json.still_due) && (json.still_due as number) >= 0)) bad('/still_due', 'still_due must be a whole number');
  if (json.attempts !== undefined && !Array.isArray(json.attempts)) bad('/attempts', 'attempts must be a list');
  if (!Array.isArray(json.ops)) bad('/ops', 'ops must be a list');
  else json.ops.forEach((op, i) => {
    const at = `/ops/${i}`;
    if (!isObj(op)) return bad(at, 'op must be an object');
    if (!OPS.includes(op.op as never)) return bad(`${at}/op`, op.op === 'delete' ? 'There is no delete operation' : 'unknown operation');
    if (typeof op.record_id !== 'string' || !ID.test(op.record_id)) bad(`${at}/record_id`, 'not a record id');
    for (const k of Object.keys(op)) if (!['op', 'record_id', 'field', 'value', 'record', 'expect', 'evidence', 'note'].includes(k)) bad(`${at}/${k}`, 'unknown property');
    const needs = { confirm: ['field', 'evidence'], set: ['field', 'value', 'evidence'], add_record: ['record'], set_lifecycle: ['value', 'evidence'], add_alternate: ['field', 'value', 'evidence'], report_failure: ['field', 'note'] }[op.op as ChangeOp['op']];
    for (const n of needs) if (op[n] === undefined) bad(`${at}/${n}`, `${String(op.op)} needs ${n}`);
    if (op.field !== undefined && (typeof op.field !== 'string' || !/^[a-z][a-z0-9_]*$/.test(op.field) || op.field === '__proto__')) bad(`${at}/field`, 'not a field name');
    if (op.op === 'set_lifecycle' && !SET_LIFECYCLE.includes(String(op.value))) bad(`${at}/value`, 'lifecycle must be active, closed or moved');
    if (op.evidence !== undefined) shapeEvidence(op.evidence, `${at}/evidence`, bad);
    if (op.record !== undefined) shapeRecord(op.record, `${at}/record`, bad);
  });
  return { changeSet: out.length ? null : (json as unknown as ChangeSet), notices: out };
}
function shapeEvidence(v: unknown, at: string, bad: (w: string, m: string) => void): void {
  if (!isObj(v)) return bad(at, 'evidence must be an object');
  for (const k of ['url', 'retrieved_at', 'method']) if (typeof v[k] !== 'string') bad(`${at}/${k}`, `${k} must be text`);
  if (v.quote !== null && typeof v.quote !== 'string') bad(`${at}/quote`, 'quote must be text or null');
  if (v.archived_url !== null && typeof v.archived_url !== 'string') bad(`${at}/archived_url`, 'archived_url must be text or null');
  if (!isObj(v.verifier) || typeof v.verifier.name !== 'string') bad(`${at}/verifier`, 'verifier needs kind and name');
}
const textOrNull = (v: unknown) => v === undefined || v === null || typeof v === 'string';
const texts = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const STATUSES = ['verified', 'unverified', 'stale', 'disputed', 'not_applicable'];
export function shapeClaim(c: unknown, at: string, bad: (w: string, m: string) => void): void {
  if (!isObj(c) || !('value' in c) || !texts(c.evidence) || !STATUSES.includes(String(c.status)) || !textOrNull(c.check_date)) return bad(at, 'claim needs value, status, check_date and evidence');
  if (c.alternates !== undefined && !(Array.isArray(c.alternates) && c.alternates.every((a) => isObj(a) && 'value' in a && texts(a.evidence)))) bad(`${at}/alternates`, 'alternates must be a list of values with evidence');
}
function shapeRecord(v: unknown, at: string, bad: (w: string, m: string) => void): void {
  if (!isObj(v)) return bad(at, 'record must be an object');
  if (typeof v.id !== 'string' || !ID.test(v.id)) bad(`${at}/id`, 'not a record id');
  if (!CATEGORIES.includes(v.category as never)) bad(`${at}/category`, 'unknown category');
  if (!SET_LIFECYCLE.includes(String(v.lifecycle))) bad(`${at}/lifecycle`, 'unknown lifecycle');
  if (!isObj(v.name) || typeof v.name.value !== 'string') bad(`${at}/name`, 'name needs a value');
  if (!isObj(v.location)) bad(`${at}/location`, 'location must be an object');
  else {
    const l = v.location;
    for (const k of ['terminal', 'level', 'near', 'zone_text']) if (!textOrNull(l[k])) bad(`${at}/location/${k}`, 'must be text or null');
    if (![undefined, null, 'airside', 'landside', 'both'].includes(l.side as never)) bad(`${at}/location/side`, 'must be airside, landside, both or null');
    if (l.geo !== undefined && l.geo !== null && !(isObj(l.geo) && Number.isFinite(l.geo.lat) && Number.isFinite(l.geo.lon))) bad(`${at}/location/geo`, 'geo needs lat and lon');
  }
  if (!isObj(v.claims)) bad(`${at}/claims`, 'claims must be an object');
  else for (const [k, c] of Object.entries(v.claims)) shapeClaim(c, `${at}/claims/${k}`, bad);
  if (v.steps !== undefined && !(Array.isArray(v.steps) && v.steps.every((s) => isObj(s) && typeof s.text === 'string' && textOrNull(s.where)))) bad(`${at}/steps`, 'steps must be a list of texts');
  if (v.safety !== undefined && !(isObj(v.safety) && textOrNull(v.safety.note))) bad(`${at}/safety`, 'safety must be an object');
  if (!isObj(v.evidence)) bad(`${at}/evidence`, 'evidence must be an object');
  else for (const [k, e] of Object.entries(v.evidence)) shapeEvidence(e, `${at}/evidence/${k}`, bad);
}

/** Semantic checks against what is stored now. */
export function changeSetNotices(cs: ChangeSet, meta: AirportMeta | null, records: Record<string, AirportRecord>): Notice[] {
  const out: Notice[] = [];
  if (!meta || meta.iata !== cs.airport) out.push(E('E_AIRPORT_UNKNOWN', cs.airport, 'This airport is not saved on this device'));
  const touched = new Set(cs.ops.map((o) => o.record_id));
  if (touched.size > MAX_RECORDS) out.push(E('E_TOO_MANY_RECORDS', '/ops', `At most ${MAX_RECORDS} records per change set`));
  const added = new Set<string>();
  cs.ops.forEach((op, i) => {
    const at = `/ops/${i}`;
    if (!op.record_id.startsWith(`${cs.airport}:`)) out.push(E('E_MORE_THAN_ONE_AIRPORT', at, 'One airport per change set'));
    const cur = records[op.record_id];
    if (op.op === 'add_record') {
      if (cur || added.has(op.record_id)) out.push(E('E_ID_EXISTS', at, 'A record with this ID already exists'));
      added.add(op.record_id);
      if (op.record && op.record.id !== op.record_id) out.push(E('E_ID_MISMATCH', at, 'record.id and record_id differ'));
      if (op.record && meta) out.push(...recordNotices(op.record, meta).map((n) => ({ ...n, where: `${at} ${n.where}` })));
      return;
    }
    if (!cur) { out.push(E('E_ID_UNKNOWN', at, `${op.record_id} does not exist`)); return; }
    if (op.evidence && op.op !== 'report_failure') {
      out.push(...evidenceNotices(`${at}/evidence`, op.evidence));
      const prev = op.field ? cur.claims[op.field]?.check_date : null;
      if (prev && op.evidence.retrieved_at.slice(0, 10) < prev) out.push(E('E_EVIDENCE_OLDER', at, 'Evidence is older than the current check'));
    }
    if (op.field === 'password' && op.op !== 'confirm' && op.op !== 'report_failure') out.push(E('E_PASSWORD_NOT_POSTED', at, 'Change sets cannot set Wi-Fi passwords'));
    if (op.field === 'ssid') out.push(...ssidNotices(at, op.value));
    if (op.op === 'confirm' && op.field && !cur.claims[op.field]) out.push(E('E_FIELD_UNKNOWN', at, `${op.field} does not exist`));
    if (op.expect && 'value' in op.expect && op.field) {
      const now = cur.claims[op.field]?.value ?? null;
      if (JSON.stringify(now) !== JSON.stringify(op.expect.value)) out.push(W('W_EXPECT_MISMATCH', at, 'The stored value changed since this was written'));
    }
    out.push(...textNotices(at, { value: op.value, evidence: op.evidence, note: op.note }));
  });
  return out;
}
