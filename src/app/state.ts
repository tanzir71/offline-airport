/* One small store. Local data renders first; the network only ever adds to it. */
import { useEffect, useState } from 'preact/hooks';
import ttlFile from '../../data/ttl.json';
import { db, getSetting, setSetting, type Discovery, type SavedPack, type Trip } from '../lib/db';
import { mergeAirport, type MergedRecord, type OverlayEdit } from '../lib/overlay';
import { downloadAirport, downloadCountry, downloadFx, fetchIndex, recheck, removeAirport, VerifyError } from '../lib/packs';
import { PortalError, probe, type Conn } from '../lib/net';
import { refreshSearch } from '../lib/search';
import type { AirportIndex, AirportRecord, CountryPack, FxSnapshot, Manifest, TtlTable } from '../lib/types';

export const TTL = ttlFile.ttl as unknown as TtlTable;

export interface Download { iata: string; state: 'waiting' | 'running' | 'done' | 'error'; done: number; total: number; error?: string }
export interface State {
  ready: boolean;
  conn: Conn;
  manifest: Manifest | null;
  index: AirportIndex | null;
  packs: Record<string, SavedPack>;
  countries: Record<string, CountryPack>;
  fx: FxSnapshot | null;
  base: Record<string, Record<string, AirportRecord>>;
  records: Record<string, Record<string, MergedRecord>>;
  overlay: OverlayEdit[];
  outbox: Discovery[];
  trips: Trip[];
  downloads: Record<string, Download>;
  settings: { theme: 'auto' | 'day' | 'night'; onboarded: boolean; airport: string | null; deviceName: string };
  storage: { persisted: boolean | null; used: number; free: number } | null;
  update: (() => void) | null;
  install: (() => Promise<void>) | null;
  sheet: Sheet | null;
  toast: string | null;
  pick: string[];
}
export type Sheet = { kind: 'evidence' | 'correct'; id: string; field: string } | { kind: 'discovery'; id: string };
const initial: State = {
  ready: false, conn: 'unknown', manifest: null, index: null, packs: {}, countries: {}, fx: null, base: {}, records: {}, overlay: [], outbox: [], trips: [],
  downloads: {}, settings: { theme: 'auto', onboarded: false, airport: null, deviceName: 'this-phone' }, storage: null, update: null, install: null, sheet: null, toast: null, pick: [],
};
let state = initial;
const subs = new Set<() => void>();
export const get = () => state;
export function set(patch: Partial<State>): void { state = { ...state, ...patch }; for (const f of subs) f(); }
export function useStore<T>(pick: (s: State) => T): T {
  const [v, setV] = useState(() => pick(state));
  useEffect(() => {
    const on = () => setV(() => pick(state));
    on();
    subs.add(on);
    return () => { subs.delete(on); };
  }, []);
  return v;
}
/** Current time, re-read every 30 s so countdowns and freshness stay honest. */
export function useNow(every = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), every); return () => clearInterval(t); }, [every]);
  return now;
}

export async function reload(): Promise<void> {
  const d = await db();
  const [recs, overlay, outbox, trips, keys] = await Promise.all([d.getAll('records'), d.getAll('overlay'), d.getAll('outbox'), d.getAll('trips'), d.getAllKeys('settings')]);
  const packs: State['packs'] = {}, countries: State['countries'] = {}, base: State['base'] = {}, records: State['records'] = {};
  for (const k of keys) {
    if (k.startsWith('pack:')) packs[k.slice(5)] = (await getSetting<SavedPack>(k))!;
    else if (k.startsWith('country:')) countries[k.slice(8)] = (await getSetting<CountryPack>(k))!;
  }
  for (const r of recs) (base[r.airport] ??= {})[r.id] = r;
  for (const iata of new Set([...Object.keys(packs), ...Object.keys(base)])) records[iata] = mergeAirport(base[iata] ?? {}, overlay.filter((e) => e.airport === iata));
  const settings = { ...initial.settings, ...((await getSetting<Partial<State['settings']>>('app')) ?? {}) };
  trips.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  set({ packs, countries, base, records, overlay, outbox, trips, settings, fx: (await getSetting<FxSnapshot>('fx')) ?? null, index: state.index ?? (await getSetting<AirportIndex>('index')) ?? null, ready: true });
}
export async function changed(): Promise<void> { await reload(); refreshSearch(); }

export async function saveSettings(patch: Partial<State['settings']>): Promise<void> {
  const settings = { ...state.settings, ...patch };
  set({ settings });
  await setSetting('app', settings);
}

let checking: Promise<Conn> | null = null;
export function checkConnection(): Promise<Conn> {
  checking ??= (async () => {
    const { conn, manifest } = await probe();
    set(manifest ? { conn, manifest } : { conn });
    if (manifest) {
      try { const index = await fetchIndex(); set({ index }); await setSetting('index', index); } catch { /* keep the saved index */ }
      const packs = { ...state.packs };
      const now = new Date().toISOString();
      for (const p of Object.values(packs)) if (manifest.airports[p.iata]?.sha256 === p.sha256) { packs[p.iata] = { ...p, verified_at: now }; await setSetting(`pack:${p.iata}`, packs[p.iata]); }
      set({ packs });
    }
    return conn;
  })().finally(() => { checking = null; });
  return checking;
}
export const updatesDue = (s: State) => (s.manifest ? Object.values(s.packs).filter((p) => s.manifest!.airports[p.iata] && s.manifest!.airports[p.iata]!.sha256 !== p.sha256).map((p) => p.iata) : []);

const message = (e: unknown) => (e instanceof PortalError ? 'A Wi-Fi login page answered instead. Nothing was changed.' : e instanceof VerifyError ? 'The file did not match its fingerprint. The old copy was kept.' : 'No internet. Nothing was changed.');

/** Saves airports one after another. Each is verified before it replaces the old copy. */
export async function download(iatas: string[]): Promise<boolean> {
  const setD = (iata: string, d: Partial<Download>) => set({ downloads: { ...state.downloads, [iata]: { ...state.downloads[iata]!, ...d } } });
  set({ downloads: { ...state.downloads, ...Object.fromEntries(iatas.map((iata) => [iata, { iata, state: 'waiting', done: 0, total: state.index?.airports.find((a) => a.iata === iata)?.bytes ?? 0 } satisfies Download])) } });
  const { conn, manifest } = await probe();
  set(manifest ? { conn, manifest } : { conn });
  if (!manifest) {
    for (const i of iatas) setD(i, { state: 'error', error: message(conn === 'portal' ? new PortalError() : null) });
    return false;
  }
  let ok = true;
  for (const iata of iatas) {
    setD(iata, { state: 'running', total: manifest.airports[iata]?.bytes ?? 0 });
    try {
      const p = await downloadAirport(manifest, iata, (done, total) => setD(iata, { done, total }));
      await downloadCountry(manifest, p.country);
      setD(iata, { state: 'done', done: p.bytes, total: p.bytes });
      await reload();
    } catch (e) { ok = false; setD(iata, { state: 'error', error: message(e) }); }
  }
  try { const fx = await downloadFx(manifest); if (fx) set({ fx }); } catch { /* the old snapshot stays */ }
  await requestPersist();
  await changed();
  if (!state.settings.airport && iatas[0]) await saveSettings({ airport: iatas[0] });
  return ok;
}
/** Re-hashes every saved pack, then downloads the ones the server has newer copies of. */
export async function recheckAll(): Promise<{ ok: string[]; bad: string[]; updated: string[]; conn: Conn }> {
  const ok: string[] = [], bad: string[] = [];
  for (const p of Object.values(state.packs)) ((await recheck(p)) ? ok : bad).push(p.iata);
  const conn = await checkConnection();
  const due = conn === 'online' ? [...new Set([...bad, ...updatesDue(state)])] : [];
  if (due.length) await download(due);
  await refreshStorage();
  return { ok, bad, updated: due, conn };
}
export async function remove(iata: string): Promise<void> {
  await removeAirport(iata);
  if (state.settings.airport === iata) await saveSettings({ airport: null });
  await changed();
}

export async function refreshStorage(): Promise<void> {
  try {
    const [persisted, est] = await Promise.all([navigator.storage.persisted(), navigator.storage.estimate()]);
    set({ storage: { persisted, used: est.usage ?? 0, free: Math.max(0, (est.quota ?? 0) - (est.usage ?? 0)) } });
  } catch { set({ storage: null }); }
}
export async function requestPersist(): Promise<void> {
  try { await navigator.storage.persist(); } catch { /* not supported */ }
  await refreshStorage();
}

export async function boot(): Promise<void> {
  await reload();
  void refreshStorage();
  void checkConnection();
  const again = () => { if (document.visibilityState === 'visible') void checkConnection(); };
  document.addEventListener('visibilitychange', again);
  addEventListener('online', again);
  addEventListener('offline', () => set({ conn: 'offline' }));
  addEventListener('appinstalled', () => void requestPersist());
  setInterval(again, 120_000);
  if (matchMedia('(display-mode: standalone)').matches) void requestPersist();
}
export { PortalError };
