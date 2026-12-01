import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { mergeAirport, mergeRecord, makeEdit } from '../../src/lib/overlay';
import { quickHash, stable } from '../../src/lib/hash';
import { minutesUntil, openAt, span, airportNow, daysUntil, tripDate } from '../../src/lib/time';
import type { ChangeOp, Evidence } from '../../src/lib/types';
import { recordsOf } from '../../scripts/data';

const base = recordsOf('IST');
const M11 = 'IST:metro:m11';
const ev: Evidence = { url: 'https://example.org/', archived_url: null, retrieved_at: '2026-12-01T10:00:00Z', quote: 'last train 01:10', method: 'on_site_observation', verifier: { kind: 'person', name: 'you' } };
const op = (o: Partial<ChangeOp>): ChangeOp => ({ op: 'set', record_id: M11, field: 'last_departure', value: '01:10', evidence: ev, ...o });
const now = new Date('2026-12-01T12:00:00Z');

describe('overlay merge', () => {
  it('lets the user edit win and keeps the base untouched', () => {
    const before = stable(base);
    const m = mergeAirport(base, [makeEdit(op({}), base[M11], 'you', 'you', now)]);
    expect(m[M11]!.claims.last_departure).toMatchObject({ value: '01:10', status: 'verified', check_date: '2026-12-01' });
    expect(m[M11]!.edits!.last_departure!.source).toBe('you');
    expect(stable(base)).toBe(before);
  });
  it('keeps baseHash and flags a later pack update to the same claim', () => {
    const edit = makeEdit(op({}), base[M11], 'you', 'you', now);
    expect(edit.baseHash).toBe(quickHash(base[M11]!.claims.last_departure));
    const updated = structuredClone(base[M11]!);
    updated.claims.last_departure!.value = '00:30';
    const m = mergeRecord(updated, [edit])!;
    expect(m.claims.last_departure!.value).toBe('01:10');
    expect(m.conflicts).toEqual(['last_departure']);
    expect(mergeRecord(base[M11], [edit])!.conflicts).toBeUndefined();
  });
  it('confirms, disputes, closes and adds, and never deletes', () => {
    const apply = (o: Partial<ChangeOp>) => mergeRecord(base[M11], [makeEdit(op(o), base[M11], 'agent', 'test', now)])!;
    expect(apply({ op: 'confirm', value: undefined }).claims.last_departure).toMatchObject({ value: '00:58', check_date: '2026-12-01' });
    expect(apply({ op: 'add_alternate' }).claims.last_departure).toMatchObject({ value: '00:58', status: 'disputed' });
    expect(apply({ op: 'set_lifecycle', field: undefined, value: 'closed' }).lifecycle).toBe('closed');
    const rec = { ...structuredClone(base[M11]!), id: 'IST:metro:new-line' };
    const added = mergeAirport(base, [makeEdit({ op: 'add_record', record_id: rec.id, record: rec }, undefined, 'you', 'you', now)]);
    expect(added['IST:metro:new-line']!.name.value).toBe(rec.name.value);
    expect(Object.keys(added)).toHaveLength(Object.keys(base).length + 1);
  });
  it('a failure report changes no value', () => {
    const m = mergeRecord(base[M11], [makeEdit(op({ op: 'report_failure', value: undefined, evidence: undefined, note: 'wrong' }), base[M11], 'you', 'you', now)])!;
    expect(m.claims).toEqual(base[M11]!.claims);
    expect(m.edits!['@problem.last_departure']).toBeTruthy();
  });
});

describe('time', () => {
  it('counts down to a last train after midnight', () => {
    expect(minutesUntil('00:58', 23 * 60 + 52)).toBe(66);
    expect(span(66)).toBe('1 h 06 m');
    expect(minutesUntil('00:58', 70)).toBe(-12);
    expect(minutesUntil('23:30', 22 * 60)).toBe(90);
    expect(minutesUntil('23:30', 10)).toBe(-40);
  });
  it('reads opening hours', () => {
    expect(openAt('24 h', 0)).toBe(true);
    expect(openAt('05:00–01:00', 30)).toBe(true);
    expect(openAt('05:00–01:00', 180)).toBe(false);
    expect(openAt('ask', 0)).toBeNull();
  });
  it('uses the airport clock', () => {
    expect(airportNow('Europe/Istanbul', new Date('2026-12-14T20:52:00Z'))).toEqual({ ymd: '2026-12-14', hm: '23:52', minutes: 1432 });
    expect(daysUntil('2026-12-14', '2026-12-01')).toBe(13);
    expect(tripDate('2026-12-13')).toBe('Sun 13 Dec');
  });
});

describe('packs', () => {
  it('verifies before swapping and keeps the old pack on mismatch', async () => {
    const { db } = await import('../../src/lib/db');
    const { downloadAirport, VerifyError } = await import('../../src/lib/packs');
    const { sha256 } = await import('../../src/lib/hash');
    const body = (n: number) => new TextEncoder().encode(JSON.stringify({ schema: 'airport-pack/v1', meta: { iata: 'IST' }, records: Object.fromEntries(Object.entries(base).slice(0, n)) }));
    const man = async (b: Uint8Array<ArrayBuffer>) => ({ airports: { IST: { path: 'airports/IST.x.json', sha256: await sha256(b), bytes: b.length, records: 0, country: 'TR' } } }) as never;
    const serve = (b: BodyInit) => { globalThis.fetch = (async () => new Response(b)) as typeof fetch; };
    const good = body(10);
    serve(good);
    await downloadAirport(await man(good), 'IST');
    const d = await db();
    expect(await d.count('records')).toBe(10);
    const next = body(5);
    serve('<html>portal</html>');
    await expect(downloadAirport(await man(next), 'IST')).rejects.toBeInstanceOf(VerifyError);
    expect(await d.count('records')).toBe(10);
    serve(next);
    await downloadAirport(await man(next), 'IST');
    expect(await d.count('records')).toBe(5);
  });
});
