/* Things the traveller does. Each writes to IndexedDB first and never needs a network. */
import { db, type Trip } from '../lib/db';
import { draftOp, seenOnSite, monthOf, signed, type Discovery } from '../lib/discovery';
import { makeEdit, type OverlayEdit } from '../lib/overlay';
import { valueText } from '../lib/labels';
import type { AirportRecord, ChangeOp, Evidence, Json } from '../lib/types';
import { changed, get, recheckAll, reload, set } from './state';

let timer = 0;
export function toast(text: string): void {
  set({ toast: text });
  clearTimeout(timer);
  timer = window.setTimeout(() => set({ toast: null }), 4000);
}
export const uuid = () => crypto.randomUUID();

/** Re-checks every saved pack against its fingerprint and downloads the airports whose published data changed. */
export async function checkUpdates(): Promise<void> {
  const r = await recheckAll();
  toast(r.bad.length && r.conn !== 'online' ? `${r.bad.join(', ')} did not match its fingerprint. Go online and download again.`
    : r.updated.length ? `Updated ${r.updated.join(', ')}.` : r.conn === 'online' ? 'Every airport is up to date.' : 'Every pack is intact. No internet to look for updates.');
}

export async function saveTrip(t: Trip): Promise<void> { await (await db()).put('trips', { ...t, updatedAt: new Date().toISOString() }); await reload(); }
export async function deleteTrip(id: string): Promise<void> { await (await db()).delete('trips', id); await reload(); }

export async function putEdits(list: OverlayEdit[]): Promise<void> {
  const tx = (await db()).transaction('overlay', 'readwrite');
  for (const e of list) void tx.store.put(e);
  await tx.done;
  await changed();
}
export async function dropEdit(key: string): Promise<void> { await (await db()).delete('overlay', key); await changed(); }

export async function putDiscovery(d: Discovery): Promise<void> { await (await db()).put('outbox', d); await reload(); }
export async function dropDiscovery(id: string): Promise<void> { await (await db()).delete('outbox', id); await reload(); }
export async function markOpened(list: Discovery[]): Promise<void> {
  const tx = (await db()).transaction('outbox', 'readwrite');
  for (const d of list) void tx.store.put({ ...d, state: 'opened' });
  await tx.done;
  await reload();
}

const baseOf = (r: AirportRecord) => get().base[r.airport]?.[r.id];
function mine(value: string, now: Date): Evidence {
  const q = `Seen on site: ${value}`.slice(0, 300);
  return { ...seenOnSite(q, monthOf(now)), retrieved_at: `${now.toISOString().slice(0, 10)}T00:00:00Z` };
}
/** A correction: kept as an edit on this phone, and queued so it can be shared later. */
export async function report(r: AirportRecord, kind: 'confirm' | 'set' | 'closed' | 'failure', field: string, value: Json, note: string, share: boolean): Promise<void> {
  const now = new Date();
  const text = kind === 'closed' ? `${r.name.value} is closed` : kind === 'failure' ? note || `${r.name.value} did not work` : `${valueText(field, value)}`;
  const op = (ev: Evidence): ChangeOp => kind === 'confirm' ? { op: 'confirm', record_id: r.id, field, evidence: ev }
    : kind === 'set' ? { op: 'set', record_id: r.id, field, value, expect: { value: r.claims[field]?.value ?? null }, evidence: ev, ...(note ? { note } : {}) }
    : kind === 'closed' ? { op: 'set_lifecycle', record_id: r.id, value: 'closed', evidence: ev, ...(note ? { note } : {}) }
    : { op: 'report_failure', record_id: r.id, field, note: text };
  await putEdits([makeEdit(op(mine(text, now)), baseOf(r), 'you', 'you', now)]);
  if (share) {
    const title = `${r.name.value} ${kind === 'confirm' ? 'confirmed' : kind === 'set' ? 'changed' : kind === 'closed' ? 'closed' : 'didn’t work'}`;
    const sub = kind === 'confirm' ? '“It worked” · one tap' : kind === 'set' ? `Now ${valueText(field, value)}` : note || (kind === 'closed' ? 'No longer there' : 'Reported on site');
    await putDiscovery(await signed(draftOp(r, op(seenOnSite(`Seen on site: ${text}`, monthOf(now))), title, sub, now, uuid())));
  }
}
