import { describe, expect, it } from 'vitest';
import { ageInDays, confidence, freshness, freshShare, recordFreshness, ttlFor, worst } from '../../src/lib/freshness';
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
