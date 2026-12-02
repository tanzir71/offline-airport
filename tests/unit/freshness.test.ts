import { describe, expect, it } from 'vitest';
import { ageInDays, confidence, freshness, freshShare, packStatus, recordFreshness, shareStatus, ttlFor, verbFor, worst } from '../../src/lib/freshness';
import type { AirportRecord, Claim, Evidence, TtlTable } from '../../src/lib/types';
import { json, recordsOf } from '../../scripts/data';

const NOW = new Date('2026-12-01T21:40:00Z');
const ttl = json<{ ttl: TtlTable }>('data/ttl.json').ttl;
const claim = (o: Partial<Claim> = {}): Claim => ({ value: 1, status: 'verified', check_date: '2026-12-01', evidence: ['ev1'], ...o });
const day = (n: number) => new Date(Date.UTC(2026, 11, 1) - n * 86_400_000).toISOString().slice(0, 10);

describe('ttlFor', () => {
  it('prefers category and field, then category default, then global', () => {
    expect(ttlFor(ttl, 'metro', 'fare')).toBe(90);
    expect(ttlFor(ttl, 'wifi_network', 'something')).toBe(180);
    expect(ttlFor(ttl, 'toilet', 'step_free')).toBe(270);
    expect(ttlFor(ttl, 'nothing', 'nothing')).toBe(365);
  });
  it('lets an observed wifi password expire after 30 days', () => expect(ttlFor(ttl, 'wifi_network', 'password')).toBe(30));
});

describe('ageInDays', () => {
  it('counts calendar days and never goes negative', () => {
    expect(ageInDays('2026-12-01', NOW)).toBe(0);
    expect(ageInDays('2026-11-30', new Date('2026-12-01T00:01:00Z'))).toBe(1);
    expect(ageInDays('2027-01-01', NOW)).toBe(0);
    expect(ageInDays('2026-11-30T23:59:00Z', NOW)).toBe(1);
  });
});

describe('freshness', () => {
  it.each([
    [0, 'verified', 'Checked today'], [12, 'verified', 'Checked 12 d ago'], [50, 'verified', 'Checked 50 d ago'],
    [51, 'aging', 'Checked 51 d ago'], [100, 'aging', 'Checked 100 d ago'], [101, 'stale', 'Stale · 3 mo'], [213, 'stale', 'Stale · 7 mo'],
  ])('age %i of TTL 100 is %s', (age, status, label) => {
    expect(freshness(claim({ check_date: day(age) }), 100, NOW)).toMatchObject({ status, label, ageDays: age });
  });
  it('is unverified without a check date or with that status', () => {
    expect(freshness(claim({ check_date: null, status: 'unverified', evidence: [] }), 100, NOW)!.status).toBe('unverified');
    expect(freshness(claim({ status: 'unverified' }), 100, NOW)!.status).toBe('unverified');
  });
  it('puts a dispute before age', () => {
    const alternates = [{ value: 2, rank: 'normal' as const, evidence: ['ev2'] }];
    expect(freshness(claim({ status: 'disputed', alternates, check_date: day(900) }), 100, NOW)!.status).toBe('disputed');
    expect(freshness(claim({ alternates: [{ ...alternates[0]!, rank: 'deprecated' }] }), 100, NOW)!.status).toBe('verified');
  });
  it('returns null for a fact that does not apply', () => expect(freshness(claim({ status: 'not_applicable' }), 100, NOW)).toBeNull());
});

describe('summaries', () => {
  it('keeps the worst status', () => {
    const f = (age: number) => freshness(claim({ check_date: day(age) }), 100, NOW);
    expect(worst([f(3), f(60), null])!.status).toBe('aging');
    expect(worst([f(3), f(200)])!.status).toBe('stale');
    expect(worst([null])).toBeNull();
  });
  it('matches the sample ages in the design', () => {
    const ist = recordsOf('IST');
    const st = (id: string) => recordFreshness(ist[id] as AirportRecord, ttl, NOW)!.status;
    expect(st('IST:wifi_network:iga-wifi')).toBe('disputed');
    expect(st('IST:atm:arrivals-exits')).toBe('verified');
    expect(st('IST:water:baggage-hall')).toBe('aging');
    expect(st('IST:currency_exchange:arrivals')).toBe('stale');
    expect(st('IST:rest_zone:overnight')).toBe('unverified');
    expect(st('IST:sim_kiosk:arrivals-desk')).toBe('disputed');
  });
  it('reports the share of fresh facts', () => {
    const { pct } = freshShare(Object.values(recordsOf('IST')), ttl, NOW);
    expect(pct).toBeGreaterThan(50);
    expect(pct).toBeLessThanOrEqual(100);
    expect(freshShare([], ttl, NOW).pct).toBe(0);
  });
  it('halves confidence at one TTL', () => {
    const ev = { method: 'official_site', retrieved_at: `${day(100)}T00:00:00Z` } as Evidence;
    expect(confidence(ev, 100, NOW)).toBeCloseTo(0.45, 5);
  });
});

describe('packStatus', () => {
  const fact = (o: Partial<Claim> = {}, t = 180) => ({ claim: claim(o), ttl: t });
  it('judges the arrival card, not every place in the pack', () => {
    expect(packStatus([fact(), fact({ check_date: day(30) })], 0, NOW)).toEqual({ status: 'verified', word: 'VERIFIED', label: 'Arrival card checked 30 d ago' });
    expect(packStatus([fact(), fact({ check_date: day(100) })], 0, NOW)).toMatchObject({ status: 'aging', word: 'AGING' });
    expect(packStatus([fact(), fact({ check_date: day(200) })], 0, NOW)).toMatchObject({ status: 'stale', word: 'STALE' });
  });
  it('says map only when nobody has checked the arrival card', () => {
    expect(packStatus([], 0, NOW)).toEqual({ status: 'unverified', word: 'MAP ONLY', label: 'Arrival card not checked yet' });
  });
  it('lets a dispute show on its step, not on the board', () => {
    expect(packStatus([fact({ status: 'disputed' })], 0, NOW)).toMatchObject({ status: 'verified', label: 'Arrival card checked today' });
  });
  it('ages a card that is partly unchecked, and a pack nobody refreshed', () => {
    expect(packStatus([fact(), fact({ status: 'unverified', check_date: null })], 0, NOW)).toMatchObject({ status: 'aging', label: 'Arrival card partly checked' });
    expect(packStatus([fact()], 30, NOW)).toMatchObject({ status: 'aging', label: 'Pack checked 30 d ago' });
    expect(packStatus([], 61, NOW)).toMatchObject({ status: 'stale', label: 'Pack checked 61 d ago' });
  });
  it('colours the share of fresh facts by the same cut-offs', () => {
    expect([shareStatus(80), shareStatus(50), shareStatus(12)]).toEqual(['verified', 'aging', 'stale']);
  });
});

describe('map facts', () => {
  it('say when they were mapped, not checked', () => {
    const c = claim({ check_date: day(40) });
    const onMap = { evidence: { ev1: { method: 'osm' } as Evidence } };
    const checked = { evidence: { ev1: { method: 'official_site' } as Evidence } };
    expect(verbFor(onMap, c)).toBe('Mapped');
    expect(verbFor(checked, c)).toBe('Checked');
    expect(freshness(c, 365, NOW, undefined, 'Mapped')!.label).toBe('Mapped 40 d ago');
    expect(freshness(claim({ check_date: day(800) }), 365, NOW, undefined, 'Mapped')!.label).toBe('Stale · mapped 2 y ago');
    expect(freshness(c, 365, NOW)!.label).toBe('Checked 40 d ago');
  });
});
