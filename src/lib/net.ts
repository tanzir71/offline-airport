import type { Manifest } from './types';

/** 'portal': something answered, but it was not our JSON. A Wi-Fi login page does exactly that. */
export type Conn = 'unknown' | 'online' | 'portal' | 'offline';
export const BASE = import.meta.env?.BASE_URL ?? '/';
export const dataUrl = (path: string) => `${BASE}data/${path}`;

export class PortalError extends Error { constructor() { super('A login page answered instead of the file'); } }

export function isManifest(v: unknown): v is Manifest {
  const m = v as Manifest;
  return !!m && typeof m === 'object' && m.schema === 'oa-manifest/v1' && !!m.airports && typeof m.airports === 'object' && !!m.countries &&
    Object.values(m.airports).every((a) => typeof a.path === 'string' && /^[0-9a-f]{64}$/.test(a.sha256));
}

/** Never trusts navigator.onLine: fetches the manifest and validates its JSON body. */
export async function fetchManifest(timeoutMs = 8000): Promise<Manifest> {
  const res = await fetch(dataUrl('manifest.json'), { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  if (res.type === 'opaqueredirect') throw new PortalError();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let body: unknown;
  try { body = JSON.parse(await res.text()); } catch { throw new PortalError(); }
  if (!isManifest(body)) throw new PortalError();
  return body;
}

export async function probe(): Promise<{ conn: Conn; manifest: Manifest | null }> {
  try { return { conn: 'online', manifest: await fetchManifest() }; } catch (e) {
    return { conn: e instanceof PortalError ? 'portal' : 'offline', manifest: null };
  }
}
