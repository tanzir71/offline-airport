import { db, type SavedPack } from './db';
import { sha256 } from './hash';
import { dataUrl, PortalError } from './net';
import type { AirportIndex, AirportPack, CountryPack, FxSnapshot, Manifest, ManifestFile } from './types';

export const SHARDS = 'oa-shards';
export class VerifyError extends Error { constructor(path: string) { super(`Fingerprint mismatch for ${path}`); } }
export type Progress = (done: number, total: number) => void;

/** Fetches a file and returns its bytes only if the SHA-256 matches the manifest. */
export async function fetchVerified(f: ManifestFile, onProgress?: Progress): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(dataUrl(f.path), { cache: 'no-store', redirect: 'manual' });
  if (res.type === 'opaqueredirect') throw new PortalError();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const parts: Uint8Array[] = [];
  let done = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      parts.push(value);
      done += value.length;
      onProgress?.(Math.min(done, f.bytes), f.bytes);
      if (done > f.bytes * 2 + 65536) { await reader.cancel(); throw new VerifyError(f.path); }
    }
  } else { const b = new Uint8Array(await res.arrayBuffer()); parts.push(b); done = b.length; }
  const bytes = new Uint8Array(done);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  if ((await sha256(bytes)) !== f.sha256) throw new VerifyError(f.path);
  return bytes;
}
const parse = <T>(b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as T;

/** Downloads, verifies, then swaps the pack in one transaction. Until then the old pack stays untouched. */
export async function downloadAirport(m: Manifest, iata: string, onProgress?: Progress): Promise<SavedPack> {
  const f = m.airports[iata];
  if (!f) throw new Error(`No pack for ${iata}`);
  const bytes = await fetchVerified(f, onProgress);
  const pack = parse<AirportPack>(bytes);
  if (pack.schema !== 'airport-pack/v1' || pack.meta.iata !== iata) throw new VerifyError(f.path);
  const now = new Date().toISOString();
  const saved: SavedPack = { iata, path: f.path, sha256: f.sha256, bytes: f.bytes, records: f.records, country: f.country, saved_at: now, verified_at: now, meta: pack.meta };
  if ('caches' in globalThis) {
    const cache = await caches.open(SHARDS);
    await cache.put(dataUrl(f.path), new Response(bytes, { headers: { 'content-type': 'application/json' } }));
  }
  const d = await db();
  const tx = d.transaction(['records', 'settings'], 'readwrite');
  const rec = tx.objectStore('records');
  const keep = new Set(Object.keys(pack.records));
  for (const k of await rec.index('airport').getAllKeys(iata)) if (!keep.has(k)) void rec.delete(k);
  for (const r of Object.values(pack.records)) void rec.put(r);
  void tx.objectStore('settings').put(saved, `pack:${iata}`);
  await tx.done;
  if ('caches' in globalThis) {
    const cache = await caches.open(SHARDS);
    for (const req of await cache.keys()) if (new RegExp(`/airports/${iata}\\.[0-9a-f]+\\.json$`).test(req.url) && !req.url.endsWith(f.path)) await cache.delete(req);
  }
  return saved;
}
export async function downloadCountry(m: Manifest, iso2: string): Promise<CountryPack | null> {
  const f = m.countries[iso2];
  if (!f) return null;
  const c = parse<CountryPack>(await fetchVerified(f));
  await (await db()).put('settings', { ...c, _sha256: f.sha256, _bytes: f.bytes }, `country:${iso2}`);
  return c;
}
export async function downloadFx(m: Manifest): Promise<FxSnapshot | null> {
  const f = m.reference.fx;
  if (!f) return null;
  const fx = parse<FxSnapshot>(await fetchVerified(f));
  await (await db()).put('settings', fx, 'fx');
  return fx;
}
export async function fetchIndex(): Promise<AirportIndex> {
  const res = await fetch(dataUrl('index.json'), { cache: 'no-store', redirect: 'manual' });
  if (!res.ok) throw new PortalError();
  let v: AirportIndex;
  try { v = (await res.json()) as AirportIndex; } catch { throw new PortalError(); }
  if (v?.schema !== 'oa-index/v1' || !Array.isArray(v.airports)) throw new PortalError();
  return v;
}
/** Re-hashes the saved shard and compares it with the manifest fingerprint it was saved under. */
export async function recheck(p: SavedPack): Promise<boolean> {
  const hit = await caches.match(dataUrl(p.path), { cacheName: SHARDS });
  return !!hit && (await sha256(await hit.arrayBuffer())) === p.sha256;
}
export async function removeAirport(iata: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['records', 'settings'], 'readwrite');
  for (const k of await tx.objectStore('records').index('airport').getAllKeys(iata)) void tx.objectStore('records').delete(k);
  void tx.objectStore('settings').delete(`pack:${iata}`);
  await tx.done;
  const cache = await caches.open(SHARDS);
  for (const req of await cache.keys()) if (req.url.includes(`/airports/${iata}.`)) await cache.delete(req);
}
