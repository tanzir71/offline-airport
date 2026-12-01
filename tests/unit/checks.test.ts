import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { changeSetNotices, cleanText, gateKnown, parseChangeSet, quoteFound, recordNotices } from '../../src/lib/checks';
import type { AirportRecord, ChangeSet, Evidence } from '../../src/lib/types';
import { json, list, metaOf, recordsOf } from '../../scripts/data';

const meta = metaOf('IST');
const records = recordsOf('IST');
const ajv = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
addFormats(ajv);
for (const s of list('schema')) ajv.addSchema(json(`schema/${s}`));
const validSet = ajv.getSchema('changeset.schema.json')!;

const ev = (o: Partial<Evidence> = {}): Evidence => ({
  url: 'https://example.org/wifi', archived_url: null, retrieved_at: '2026-12-01T10:00:00Z', quote: 'IGA WiFi', snippet: 'Join  IGA WiFi\nnow', method: 'official_site',
  verifier: { kind: 'agent', name: 'test' }, ...o,
});
const set = (ops: unknown[], o: object = {}) => ({ schema: 'changeset/v1', airport: 'IST', created: '2026-12-01T10:00:00Z', author: { kind: 'agent', name: 'test' }, ops, ...o });
const clone = <T>(v: T): T => structuredClone(v);
const codes = (cs: unknown) => {
  const p = parseChangeSet(cs);
  return [...p.notices, ...(p.changeSet ? changeSetNotices(p.changeSet, meta, records) : [])].map((n) => n.code);
};
const W = 'IST:wifi_network:iga-wifi';

describe('records', () => {
  it('accepts every seed record', () => {
    for (const r of Object.values(records)) expect(recordNotices(r, meta).filter((n) => n.level === 'error')).toEqual([]);
  });
  const broken = (f: (r: AirportRecord) => void) => { const r = clone(records['IST:atm:exit-13']!); f(r); return recordNotices(r, meta).map((n) => n.code); };
  it('checks terminals, levels and gates', () => {
    expect(broken((r) => { r.location.terminal = 'T9'; })).toContain('E_LOCATION_TERMINAL');
    expect(broken((r) => { r.location.level = 'L9'; })).toContain('E_LOCATION_LEVEL');
    expect(broken((r) => { r.location.near = 'Gate Z1'; })).toContain('E_LOCATION_GATE');
    expect(broken((r) => { r.location.near = 'Gate B5'; })).toContain('E_LOCATION_GATE_LANDSIDE');
    expect(gateKnown('Exit 13', meta)).toBeNull();
    expect(gateKnown('Gate F4', meta)).toBe(true);
  });
  it('checks coordinates against the airport boundary', () => {
    expect(broken((r) => { r.location.geo = { lat: 0, lon: 0, precision_m: 5 }; })).toContain('E_GEO_OUTSIDE');
    expect(broken((r) => { r.location.geo = { lat: 41.27, lon: 28.74, precision_m: 5 }; })).not.toContain('E_GEO_OUTSIDE');
  });
  it('rejects missing quotes, dangling evidence and quotes not in the source', () => {
    expect(broken((r) => { r.evidence.ev1!.quote = null; })).toContain('E_EVIDENCE_MISSING_QUOTE');
    expect(broken((r) => { delete r.evidence.ev1; })).toContain('E_EVIDENCE_DANGLING');
    expect(broken((r) => { r.evidence.ev1!.quote = 'invented'; })).toContain('E_QUOTE_NOT_IN_SOURCE');
  });
  it('refuses passwords the venue does not post', () => {
    expect(broken((r) => { r.claims.password = { value: 'secret', scope: 'customer', status: 'verified', check_date: '2026-12-01', evidence: ['ev1'] }; })).toContain('E_PASSWORD_NOT_POSTED');
    expect(broken((r) => { r.claims.password = { value: 'posted', scope: 'public_posted', status: 'verified', check_date: '2026-12-01', evidence: ['ev1'] }; })).not.toContain('E_PASSWORD_NOT_POSTED');
  });
  it('finds hidden characters and HTML', () => {
    expect(broken((r) => { r.name.value = 'ATM‮'; })).toContain('E_TEXT_HIDDEN_CHARS');
    expect(broken((r) => { r.name.value = '<b>ATM</b>'; })).toContain('E_TEXT_HTML');
    expect(cleanText('A​TM <img src=x> 1 < 2')).toBe('ATM  1 < 2');
  });
});

describe('quote check', () => {
  it('ignores whitespace, case and Unicode form', () => {
    expect(quoteFound(ev())).toBe(true);
    expect(quoteFound(ev({ quote: 'iga wifi now' }))).toBe(true);
    expect(quoteFound(ev({ quote: 'IGA FREE WiFi' }))).toBe(false);
    expect(quoteFound(ev({ snippet: undefined }))).toBeNull();
  });
});

describe('change sets', () => {
  it('accepts one of each operation', () => {
    const rec = { ...clone(records['IST:atm:exit-13']!), id: 'IST:atm:new-one' };
    expect(codes(set([
      { op: 'confirm', record_id: W, field: 'cost', evidence: ev() },
      { op: 'set', record_id: W, field: 'time_limit_minutes', value: 60, evidence: ev() },
      { op: 'add_alternate', record_id: W, field: 'ssid', value: 'IGA FREE WIFI', evidence: ev() },
      { op: 'set_lifecycle', record_id: 'IST:bus:intercity', value: 'closed', evidence: ev() },
      { op: 'report_failure', record_id: W, field: 'cost', note: 'page moved' },
      { op: 'add_record', record_id: 'IST:atm:new-one', record: rec },
    ]))).toEqual([]);
  });
  const invalid: [string, unknown, string][] = [
    ['not an object', 'x', 'E_SCHEMA'],
    ['delete', set([{ op: 'delete', record_id: W }]), 'E_SCHEMA'],
    ['wrong version', set([], { schema: 'changeset/v2' }), 'E_SCHEMA'],
    ['missing evidence', set([{ op: 'set', record_id: W, field: 'cost', value: 'free' }]), 'E_SCHEMA'],
    ['bad id', set([{ op: 'confirm', record_id: 'IST:visa:x', field: 'cost', evidence: ev() }]), 'E_SCHEMA'],
    ['unknown property', set([], { run: 'rm' }), 'E_SCHEMA'],
    ['bad lifecycle', set([{ op: 'set_lifecycle', record_id: W, value: 'deleted', evidence: ev() }]), 'E_SCHEMA'],
    ['bad field', set([{ op: 'confirm', record_id: W, field: '__proto__', evidence: ev() }]), 'E_SCHEMA'],
  ];
  it.each(invalid)('rejects %s, in the app and in the schema', (_n, cs, code) => {
    expect(codes(cs)).toContain(code);
    expect(validSet(cs)).toBe(false);
  });
  it('rejects unknown ids, other airports and too many records', () => {
    expect(codes(set([{ op: 'confirm', record_id: 'IST:atm:nope', field: 'existence', evidence: ev() }]))).toContain('E_ID_UNKNOWN');
    expect(codes(set([{ op: 'confirm', record_id: 'SIN:atm:t3-arrivals', field: 'existence', evidence: ev() }]))).toContain('E_MORE_THAN_ONE_AIRPORT');
    const many = Object.keys(records).slice(0, 26).map((record_id) => ({ op: 'report_failure', record_id, field: 'existence', note: 'x' }));
    expect(codes(set(many))).toContain('E_TOO_MANY_RECORDS');
  });
  it('rejects missing quotes, older evidence and passwords', () => {
    expect(codes(set([{ op: 'confirm', record_id: W, field: 'cost', evidence: ev({ quote: null }) }]))).toContain('E_EVIDENCE_MISSING_QUOTE');
    expect(codes(set([{ op: 'confirm', record_id: W, field: 'cost', evidence: ev({ retrieved_at: '2025-01-01T00:00:00Z' }) }]))).toContain('E_EVIDENCE_OLDER');
    expect(codes(set([{ op: 'set', record_id: W, field: 'password', value: 'x', evidence: ev() }]))).toContain('E_PASSWORD_NOT_POSTED');
  });
  it('warns when the stored value moved on', () => {
    expect(codes(set([{ op: 'set', record_id: W, field: 'cost', value: 'paid', expect: { value: 'free for 1 h' }, evidence: ev() }]))).toContain('W_EXPECT_MISMATCH');
  });
  it('agrees with the JSON schema on a valid set', () => {
    const cs: ChangeSet = set([{ op: 'confirm', record_id: W, field: 'cost', evidence: ev() }]) as ChangeSet;
    expect(validSet(cs)).toBe(true);
  });
});
