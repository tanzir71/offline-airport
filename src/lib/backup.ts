/* One JSON file: packs, corrections, trips, outbox and settings. No keys, no tokens, no photos. */
import { cleanDeep, hasHidden } from './checks';
import { db, type SavedPack, type Trip } from './db';
import type { Discovery } from './discovery';
import { quickHash, sha256 } from './hash';
import { fieldLabel, valueText } from './labels';
import { dataUrl } from './net';
import type { OverlayEdit } from './overlay';
import { SHARDS } from './packs';
import { tripDate } from './time';
import type { AirportPack, AirportRecord, CountryPack, FxSnapshot } from './types';

export interface BackupSettings { theme: 'auto' | 'day' | 'night'; airport: string | null; deviceName: string }
export interface Backup {
  schema: 'oa-backup/v1';
  created: string;
  sample: true;
  settings: BackupSettings;
  trips: Trip[];
  overlay: OverlayEdit[];
  outbox: Omit<Discovery, 'local'>[];
  packs: Record<string, { saved: SavedPack; text: string }>;
  countries: Record<string, CountryPack>;
  fx: FxSnapshot | null;
}
export interface Local {
  settings: BackupSettings & { onboarded: boolean };
  trips: Trip[]; overlay: OverlayEdit[]; outbox: Discovery[]; packs: Record<string, SavedPack>; countries: Record<string, CountryPack>; fx: FxSnapshot | null;
  base: Record<string, Record<string, AirportRecord>>;
}
export type Take = 'mine' | 'theirs';
export interface DiffRow { id: string; group: 'Packs' | 'Corrections' | 'Trips' | 'Discoveries' | 'Settings'; label: string; mine: string | null; theirs: string; take: Take }

export async function makeBackup(s: Local, now: Date): Promise<Backup> {
  const packs: Backup['packs'] = {};
  const cache = await caches.open(SHARDS);
  for (const p of Object.values(s.packs)) {
    const hit = await cache.match(dataUrl(p.path));
    if (hit) packs[p.iata] = { saved: p, text: await hit.text() };
  }
  const { theme, airport, deviceName } = s.settings;
  return {
    schema: 'oa-backup/v1', created: now.toISOString(), sample: true, settings: { theme, airport, deviceName },
    trips: s.trips, overlay: s.overlay, outbox: s.outbox.map(({ local: _l, ...d }) => d), packs, countries: s.countries, fx: s.fx,
  };
}

export class BackupError extends Error {}
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Parses an untrusted file. Every pack must match the fingerprint it was saved under, or the file is refused. */
export async function readBackup(text: string): Promise<Backup> {
  if (text.length > 40_000_000) throw new BackupError('That file is too large to be a backup.');
  let j: unknown;
  try { j = JSON.parse(text); } catch { throw new BackupError('That file is not an Offline Airport backup.'); }
  if (!isObj(j) || j.schema !== 'oa-backup/v1' || !isObj(j.settings) || !Array.isArray(j.trips) || !Array.isArray(j.overlay) || !Array.isArray(j.outbox) || !isObj(j.packs) || !isObj(j.countries)) throw new BackupError('That file is not an Offline Airport backup.');
  const b = j as unknown as Backup;
  for (const [iata, p] of Object.entries(b.packs)) {
    if (!/^[A-Z]{3}$/.test(iata) || typeof p?.text !== 'string' || p.saved?.iata !== iata || !/^airports\/[A-Z]{3}\.[0-9a-f]{8}\.json$/.test(p.saved.path)) throw new BackupError(`The ${iata} pack in this file is damaged.`);
    if ((await sha256(new TextEncoder().encode(p.text))) !== p.saved.sha256) throw new BackupError(`The ${iata} pack in this file does not match its fingerprint. Nothing was imported.`);
    const pack = JSON.parse(p.text) as AirportPack;
    if (pack.schema !== 'airport-pack/v1' || pack.meta.iata !== iata) throw new BackupError(`The ${iata} pack in this file is damaged.`);
  }
  b.overlay = b.overlay.filter((e) => isObj(e) && typeof e.key === 'string' && typeof e.record_id === 'string' && /^[A-Z]{3}:/.test(e.record_id) && typeof e.field === 'string' && e.key === `${e.record_id}#${e.field}` && isObj(e.op) && typeof e.updatedAt === 'string').map(cleanDeep);
  b.trips = b.trips.filter((t) => isObj(t) && typeof t.id === 'string' && /^[A-Z]{3}$/.test(t.iata) && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && /^\d{2}:\d{2}$/.test(t.time)).map((t) => cleanDeep({ ...t, checks: isObj(t.checks) ? t.checks : {} }) as Trip);
  b.outbox = b.outbox.filter((d) => isObj(d) && d.schema === 'discovery/v1' && typeof d.id === 'string' && !hasHidden(JSON.stringify(d)));
  return b;
}

const opText = (e: OverlayEdit | undefined): string | null => {
  if (!e) return null;
  if (e.op.op === 'confirm') return `Still right, checked ${e.op.evidence?.retrieved_at.slice(0, 10) ?? ''}`;
  if (e.op.op === 'report_failure') return e.op.note ?? 'Reported a problem';
  if (e.op.op === 'add_record') return `New: ${e.op.record?.name.value ?? ''}`;
  return valueText(e.field, e.op.value ?? null);
};
const TRIP_FIELDS = ['date', 'time', 'layover_h', 'address', 'address_note'] as const;
const tripField = (f: string) => ({ date: 'date', time: 'landing time', layover_h: 'layover', address: 'address', address_note: 'address note' })[f] ?? f;

export function diffBackup(b: Backup, s: Local): DiffRow[] {
  const rows: DiffRow[] = [];
  const name = (id: string) => s.base[id.slice(0, 3)]?.[id]?.name.value ?? b.overlay.find((e) => e.record_id === id && e.op.record)?.op.record?.name.value ?? id;
  for (const [iata, p] of Object.entries(b.packs)) {
    const cur = s.packs[iata];
    if (cur?.sha256 === p.saved.sha256) continue;
    rows.push({ id: `pack:${iata}`, group: 'Packs', label: `${iata} · ${p.saved.meta.name}`, mine: cur ? `Saved ${cur.saved_at.slice(0, 10)}` : null, theirs: `Saved ${p.saved.saved_at.slice(0, 10)}`, take: !cur || p.saved.saved_at > cur.saved_at ? 'theirs' : 'mine' });
  }
  for (const e of b.overlay) {
    const cur = s.overlay.find((x) => x.key === e.key);
    if (cur && quickHash(cur.op) === quickHash(e.op)) continue;
    rows.push({ id: `edit:${e.key}`, group: 'Corrections', label: `${e.record_id.slice(0, 3)} · ${name(e.record_id)} · ${e.field.startsWith('@') ? ({ '@record': 'new place', '@lifecycle': 'status' })[e.field] ?? 'problem' : fieldLabel(e.field).toLowerCase()}`, mine: opText(cur), theirs: opText(e) ?? '', take: cur ? 'mine' : 'theirs' });
  }
  for (const t of b.trips) {
    const cur = s.trips.find((x) => x.id === t.id);
    if (!cur) { rows.push({ id: `trip:${t.id}`, group: 'Trips', label: t.iata, mine: null, theirs: `${tripDate(t.date)}, ${t.time}`, take: 'theirs' }); continue; }
    for (const f of TRIP_FIELDS) if ((cur[f] ?? '') !== (t[f] ?? '')) rows.push({ id: `tripf:${t.id}:${f}`, group: 'Trips', label: `${t.iata} · ${tripField(f)}`, mine: String(cur[f] ?? '—'), theirs: String(t[f] ?? '—'), take: 'mine' });
    const keys = [...new Set([...Object.keys(cur.checks), ...Object.keys(t.checks)])].filter((k) => !!cur.checks[k] !== !!t.checks[k]);
    if (keys.length) rows.push({ id: `tripf:${t.id}:checks`, group: 'Trips', label: `${t.iata} · checklist`, mine: `${Object.values(cur.checks).filter(Boolean).length} ticked`, theirs: `${Object.values(t.checks).filter(Boolean).length} ticked`, take: 'mine' });
  }
  for (const d of b.outbox) if (!s.outbox.some((x) => x.id === d.id)) rows.push({ id: `out:${d.id}`, group: 'Discoveries', label: `${d.airport} · ${d.title}`, mine: null, theirs: d.key ? 'Signed' : 'Unsigned', take: 'theirs' });
  const first = !s.settings.onboarded;
  const set = (k: keyof BackupSettings, label: string) => { const m = s.settings[k], t = b.settings[k]; if (typeof t === 'string' && m !== t) rows.push({ id: `set:${k}`, group: 'Settings', label, mine: first || m === null ? null : String(m), theirs: t, take: first || m === null ? 'theirs' : 'mine' }); };
  set('theme', 'Appearance');
  set('airport', 'Current airport');
  set('deviceName', 'Device name');
  return rows;
}

/** Writes only what the traveller chose. Anything not listed as "theirs" stays as it is. */
export async function applyBackup(b: Backup, rows: DiffRow[], s: Local): Promise<{ taken: number; settings: Partial<BackupSettings> }> {
  const take = new Set(rows.filter((r) => r.take === 'theirs').map((r) => r.id));
  const cache = await caches.open(SHARDS);
  for (const [iata, p] of Object.entries(b.packs)) if (take.has(`pack:${iata}`)) await cache.put(dataUrl(p.saved.path), new Response(p.text, { headers: { 'content-type': 'application/json' } }));
  const d = await db();
  const tx = d.transaction(['records', 'overlay', 'trips', 'outbox', 'settings'], 'readwrite');
  for (const [iata, p] of Object.entries(b.packs)) {
    if (!take.has(`pack:${iata}`)) continue;
    const pack = JSON.parse(p.text) as AirportPack;
    const rec = tx.objectStore('records');
    for (const k of await rec.index('airport').getAllKeys(iata)) void rec.delete(k);
    for (const r of Object.values(pack.records)) void rec.put(r);
    const saved: SavedPack = { ...p.saved, meta: pack.meta };
    void tx.objectStore('settings').put(saved, `pack:${iata}`);
    const c = b.countries[p.saved.country];
    if (c && !s.countries[p.saved.country]) void tx.objectStore('settings').put(c, `country:${p.saved.country}`);
  }
  if (b.fx && (!s.fx || b.fx.date > s.fx.date)) void tx.objectStore('settings').put(b.fx, 'fx');
  for (const e of b.overlay) if (take.has(`edit:${e.key}`)) void tx.objectStore('overlay').put(e);
  for (const t of b.trips) {
    if (take.has(`trip:${t.id}`)) { void tx.objectStore('trips').put(t); continue; }
    const cur = s.trips.find((x) => x.id === t.id);
    const fields = [...TRIP_FIELDS, 'checks' as const].filter((f) => take.has(`tripf:${t.id}:${f}`));
    if (cur && fields.length) void tx.objectStore('trips').put({ ...cur, ...Object.fromEntries(fields.map((f) => [f, t[f]])), updatedAt: new Date().toISOString() });
  }
  for (const o of b.outbox) if (take.has(`out:${o.id}`)) void tx.objectStore('outbox').put(o as Discovery);
  await tx.done;
  const settings: Partial<BackupSettings> = {};
  if (take.has('set:theme') && ['auto', 'day', 'night'].includes(b.settings.theme)) settings.theme = b.settings.theme;
  if (take.has('set:airport') && /^[A-Z]{3}$/.test(b.settings.airport ?? '')) settings.airport = b.settings.airport;
  if (take.has('set:deviceName')) settings.deviceName = String(b.settings.deviceName).slice(0, 40);
  return { taken: take.size, settings };
}
