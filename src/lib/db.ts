import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AirportMeta, AirportRecord } from './types';
import type { OverlayEdit } from './overlay';

export interface SavedPack {
  iata: string; path: string; sha256: string; bytes: number; records: number; country: string;
  saved_at: string; verified_at: string; meta: AirportMeta;
}
export interface Trip {
  id: string; iata: string; date: string; time: string; layover_h?: number;
  /** Destination for the driver card, in the script the driver reads. */
  address?: string; address_note?: string;
  checks: Record<string, boolean>;
  updatedAt: string;
}
export type Discovery = import('./discovery').Discovery;

export interface OaDB extends DBSchema {
  records: { key: string; value: AirportRecord; indexes: { airport: string } };
  overlay: { key: string; value: OverlayEdit; indexes: { airport: string } };
  outbox: { key: string; value: Discovery };
  trips: { key: string; value: Trip };
  settings: { key: string; value: unknown };
  keys: { key: string; value: CryptoKeyPair };
}
let p: Promise<IDBPDatabase<OaDB>> | null = null;
export function db(): Promise<IDBPDatabase<OaDB>> {
  p ??= openDB<OaDB>('offline-airport', 1, {
    upgrade(d) {
      d.createObjectStore('records', { keyPath: 'id' }).createIndex('airport', 'airport');
      d.createObjectStore('overlay', { keyPath: 'key' }).createIndex('airport', 'airport');
      d.createObjectStore('outbox', { keyPath: 'id' });
      d.createObjectStore('trips', { keyPath: 'id' });
      d.createObjectStore('settings');
      d.createObjectStore('keys');
    },
    blocking() { void p?.then((d) => d.close()); p = null; },
  });
  return p;
}
export async function getSetting<T>(key: string): Promise<T | undefined> { return (await (await db()).get('settings', key)) as T | undefined; }
export async function setSetting(key: string, value: unknown): Promise<void> { await (await db()).put('settings', value, key); }
export async function delSetting(key: string): Promise<void> { await (await db()).delete('settings', key); }
