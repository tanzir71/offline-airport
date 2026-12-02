import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { applySet } from '../../scripts/apply';
import { json, metaOf, recordsOf, splitSecrets } from '../../scripts/data';
import { ingest, plain, summary } from '../../scripts/ingest-issue';
import { dueOf, queue, rank, tasksFrom, type DueField } from '../../scripts/queue';
import { checkQuote, pageText, quoteOnPage, snapshotNotice } from '../../scripts/quote-check';
import { draft, publicOf, signed, type Discovery } from '../../src/lib/discovery';
import type { AirportRecord, ChangeOp, ChangeSet, Evidence, TtlTable } from '../../src/lib/types';

const now = new Date('2026-12-14T21:05:00Z');
const base = recordsOf('IST');
const meta = metaOf('IST');
const ttl = json<{ ttl: TtlTable }>('data/ttl.json').ttl;
const SNAP = 'https://web.archive.org/web/20261214120000/https://www.istairport.com/en/';
const ev = (o: Partial<Evidence> = {}): Evidence => ({ url: 'https://www.istairport.com/en/', archived_url: SNAP, archive_status: 'ok', retrieved_at: '2026-12-14T18:00:00Z', quote: 'Open 24 hours', quote_lang: 'en', method: 'official_site', verifier: { kind: 'agent', name: 'test' }, ...o }) as Evidence;
const set = (ops: ChangeOp[], extra: Partial<ChangeSet> = {}): ChangeSet => ({ schema: 'changeset/v1', airport: 'IST', created: '2026-12-14T18:00:00Z', author: { kind: 'agent', name: 'test' }, ops, ...extra });

describe('queue', () => {
  it('puts Wi-Fi and fares first, then the longest overdue', () => {
    const d = (record_id: string, field: string, overdue_days: number): DueField => ({ record_id, field, status: 'stale', check_date: null, ttl_days: 1, overdue_days, sources: [] });
    const list = [d('IST:atm:a', 'existence', 900), d('IST:taxi:b', 'fare', 3), d('IST:wifi_network:c', 'ssid', 40), d('IST:atm:a', 'operator', 5)].sort(rank);
    expect(list.map((x) => x.field)).toEqual(['ssid', 'fare', 'existence', 'operator']);
  });
  it('gives one task to one airport and never more than 25 records', () => {
    const due = Array.from({ length: 60 }, (_, i): DueField => ({ record_id: `IST:atm:a${i}`, field: 'existence', status: 'stale', check_date: null, ttl_days: 1, overdue_days: 1, sources: [] }));
    const tasks = tasksFrom('IST', due);
    expect(tasks.map((t) => t.fields.length)).toEqual([25, 25, 10]);
    expect(tasks.map((t) => t.id)).toEqual(['IST-1', 'IST-2', 'IST-3']);
  });
  it('lists only what is due, with the pages that were cited before', () => {
    const due = dueOf(base, ttl, now);
    expect(due.length).toBeGreaterThan(0);
    for (const f of due) {
      expect(['stale', 'unverified', 'disputed']).toContain(f.status);
      for (const u of f.sources) expect(u).toMatch(/^https?:\/\//);
    }
    const q = queue(now);
    expect(q.tasks.flatMap((t) => t.fields)).toHaveLength(q.due.length);
    for (const t of q.tasks) for (const f of t.fields) expect(f.record_id.startsWith(`${t.airport}:`)).toBe(true);
  });
});

describe('quote check', () => {
  const reply = (body: string, o: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...o });
  it('reads a page the way a person would', () => {
    expect(quoteOnPage('Open 24 hours', '<p><b>Open</b>&nbsp;24\n hours</p>')).toBe(true);
    expect(quoteOnPage('“It’s free”', '<p>"It\'s free"</p>')).toBe(true);
    expect(quoteOnPage('Open 24 hours', '<script>"Open 24 hours"</script><!-- Open 24 hours -->')).toBe(false);
    expect(quoteOnPage('Open 24 hours', '<li>Open</li><li>24 minutes</li>')).toBe(false);
    expect(quoteOnPage(' ', '<p>anything</p>')).toBe(false);
    expect(pageText('a&#38;b&#x26;c&amp;d')).toBe('a&b&c&d');
  });
  it('asks Wayback for the raw capture and passes when the quote is there', async () => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => reply('<p>Open 24 hours</p>'));
    expect(await checkQuote(ev(), '/x', 'agent', f)).toBeNull();
    expect(f.mock.calls[0]![0]).toBe('https://web.archive.org/web/20261214120000id_/https://www.istairport.com/en/');
  });
  it('reports a quote that is not on the page', async () => {
    expect((await checkQuote(ev(), '/x', 'agent', async () => reply('<p>Closed</p>')))?.code).toBe('E_QUOTE_NOT_IN_ARCHIVE');
  });
  it('follows redirects inside web.archive.org and nowhere else', async () => {
    const hop = (to: string) => vi.fn(async (u: string) => (u.includes('id_/') && !u.includes('20261213') ? new Response(null, { status: 302, headers: { location: to } }) : reply('Open 24 hours')));
    expect(await checkQuote(ev(), '/x', 'agent', hop('/web/20261213000000id_/https://www.istairport.com/en/'))).toBeNull();
    const out = hop('http://169.254.169.254/latest/meta-data');
    expect((await checkQuote(ev(), '/x', 'agent', out))?.code).toBe('E_ARCHIVE_UNREACHABLE');
    expect(out).toHaveBeenCalledTimes(1);
  });
  it('tries again when the archive is busy, then says it could not read it', async () => {
    let n = 0;
    expect(await checkQuote(ev(), '/x', 'agent', async () => (n++ ? reply('Open 24 hours') : reply('', { status: 503 })), 0)).toBeNull();
    expect((await checkQuote(ev(), '/x', 'agent', async () => reply('', { status: 429 }), 0))?.code).toBe('E_ARCHIVE_UNREACHABLE');
  });
  it('refuses a snapshot of another site, a snapshot from another time, and a PDF it cannot read', async () => {
    expect(snapshotNotice(ev({ url: 'https://example.org/' }), '/x', 'agent')?.code).toBe('E_ARCHIVE_OTHER_PAGE');
    expect(snapshotNotice(ev({ archived_url: SNAP.replace('20261214', '20251201') }), '/x', 'agent')?.code).toBe('E_ARCHIVE_DATE');
    expect(snapshotNotice(ev({ archived_url: 'https://web.archive.org.evil.test/web/20261214/https://www.istairport.com/' }), '/x', 'agent')?.code).toBe('E_EVIDENCE_ARCHIVE_URL');
    expect((await checkQuote(ev(), '/x', 'agent', async () => reply('%PDF', { headers: { 'content-type': 'application/pdf' } })))?.code).toBe('E_ARCHIVE_NOT_TEXT');
  });
  it('makes agents archive what they quote, and only warns a person', () => {
    expect(snapshotNotice(ev({ archived_url: null }), '/x', 'agent')?.level).toBe('error');
    expect(snapshotNotice(ev({ archived_url: null }), '/x', 'person')?.level).toBe('warning');
    expect(snapshotNotice(ev({ url: 'oa:on-site', archived_url: null }), '/x', 'crowd')).toBeNull();
  });
});

describe('apply', () => {
  const lounge = Object.values(base).find((r) => r.category === 'lounge' && r.claims.price)!;
  const quoted = (o: Partial<Evidence> = {}) => ev({ quote: 'EUR 61 per person', snippet: 'Entry is EUR 61 per person', ...o });
  it('changes the value, keeps the evidence, and writes a changelog line', () => {
    const r = applySet(set([{ op: 'set', record_id: lounge.id, field: 'price', value: 'EUR 61', expect: { value: lounge.claims.price!.value }, evidence: quoted() }]), 'p.json', meta, base, now);
    expect(r.skipped).toEqual([]);
    const c = r.records[lounge.id]!.claims.price!;
    expect(c).toMatchObject({ value: 'EUR 61', status: 'verified', check_date: '2026-12-14' });
    expect(r.records[lounge.id]!.evidence[c.evidence[0]!]!.quote).toBe('EUR 61 per person');
    expect(r.log[0]).toMatchObject({ record_id: lounge.id, field: 'price', new: 'EUR 61', patch: 'p.json' });
    expect(base[lounge.id]!.claims.price!.value).not.toBe('EUR 61');
  });
  it('leaves out an operation whose value has moved on, and keeps the rest', () => {
    const r = applySet(set([
      { op: 'set', record_id: lounge.id, field: 'price', value: 'EUR 61', expect: { value: 'EUR 1' }, evidence: quoted() },
      { op: 'report_failure', record_id: lounge.id, field: 'price', note: 'Page is gone' },
      { op: 'set', record_id: 'IST:lounge:not-there', field: 'price', value: 'EUR 61', evidence: quoted() },
    ]), 'p.json', meta, base, now);
    expect(r.skipped.map((s) => s.index)).toEqual([0, 2]);
    expect(r.log.map((l) => l.op)).toEqual(['report_failure']);
    expect(r.records[lounge.id]).toEqual(base[lounge.id]);
  });
  it('never removes a record', () => {
    const r = applySet(set([{ op: 'set_lifecycle', record_id: lounge.id, value: 'closed', evidence: quoted({ quote: 'Closed', snippet: 'Closed' }) }]), 'p.json', meta, base, now);
    expect(Object.keys(r.records)).toEqual(Object.keys(base));
    expect(r.records[lounge.id]!.lifecycle).toBe('closed');
  });
  it('keeps "nothing found" as an attempt and changes no value', () => {
    const attempt = { record_id: lounge.id, field: 'price', url: 'https://www.istairport.com/en/', outcome: 'no_information_found', ts: '2026-12-14T18:00:00Z' };
    const r = applySet(set([], { attempts: [attempt, { ...attempt, outcome: 'made_up' }, { ...attempt, record_id: 'IST:lounge:not-there' }] }), 'p.json', meta, base, now);
    expect(r.records[lounge.id]!.attempts!.at(-1)).toMatchObject({ outcome: 'no_information_found' });
    expect(r.records[lounge.id]!.claims).toEqual(base[lounge.id]!.claims);
    expect(r.skipped).toHaveLength(2);
  });
  it('logs a search for something not in the data yet against the airport', () => {
    const r = applySet(set([], { attempts: [{ field: 'existence', url: 'https://www.istairport.com/en/', outcome: 'no_information_found', ts: '2026-12-14T18:00:00Z' }] }), 'p.json', meta, base, now);
    expect(r.skipped).toEqual([]);
    expect(r.log).toEqual([expect.objectContaining({ record_id: 'IST', op: 'attempt', note: 'no_information_found' })]);
    expect(r.records).toEqual(base);
  });
  it('keeps a posted password out of the record file and out of the changelog', async () => {
    const d = draft({ airport: 'IST', category: 'wifi_network', title: 'Corner Cafe', note: '', where: { level: 'L3', side: 'airside', near: 'Gate F4', terminal: 'main' }, wifi: { ssid: 'Corner Cafe', password: 'sample-pass', sharing: 'posted' } }, base, now, '11111111-1111-4111-8111-111111111111');
    const r = applySet(set([d.op!], { author: { kind: 'person', name: 'test' } }), 'p.json', meta, base, now);
    expect(r.skipped).toEqual([]);
    const split = splitSecrets(r.records);
    expect(split.secrets['IST:wifi_network:corner-cafe']).toMatchObject({ value: 'sample-pass', scope: 'public_posted' });
    expect(JSON.stringify(split.records)).not.toContain('sample-pass');
    expect(JSON.stringify(r.log)).not.toContain('sample-pass');
    expect(Object.keys(split.secrets)).toHaveLength(1);
  });
  it('refuses what is not a change set', () => {
    expect(applySet({ schema: 'x' }, 'p.json', meta, base, now).skipped[0]!.index).toBe(-1);
  });
});

describe('discovery issues', () => {
  const load = (i: string) => (i === 'IST' ? { meta, records: base as Record<string, AirportRecord> } : null);
  const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
  const make = async (n: number, title: string): Promise<Discovery> => signed(draft({ airport: 'IST', category: 'water', title, note: 'Cold', where: { level: 'L3', side: 'airside', near: 'Gate F4', terminal: 'main' } }, base, now, id(n)));
  const payload = (...d: Discovery[]) => `\`\`\`json\n${JSON.stringify(d.map(publicOf))}\n\`\`\``;

  it('turns a signed report into a change set of ours', async () => {
    const r = await ingest({ payload: payload(await make(1, 'Fountain by F4'), await make(2, 'Fountain by F9')) }, 12, load, now);
    expect(r.dropped).toEqual([]);
    expect(r.changeSet).toMatchObject({ airport: 'IST', author: { kind: 'crowd', name: 'issue-12' } });
    expect(r.changeSet!.ops.map((o) => o.op)).toEqual(['add_record', 'add_record']);
    expect(applySet(r.changeSet, 'p', meta, base, now).skipped).toEqual([]);
  });
  it('drops what was altered after signing and what is listed twice', async () => {
    const a = await make(1, 'Fountain by F4');
    const r = await ingest({ payload: payload(a, { ...a, title: 'Other' }, a) }, 12, load, now);
    expect(r.changeSet!.ops).toHaveLength(1);
    expect(r.dropped).toHaveLength(2);
  });
  it('makes no change set from a missing payload, a broken one, or an unknown airport', async () => {
    for (const p of ['_No response_', '', '{', '{"op":"delete"}', payload({ ...(await make(1, 'X')), airport: 'ZZZ', op: null })]) expect((await ingest({ payload: p }, 1, load, now)).changeSet).toBeNull();
  });
  it('writes a summary that cannot mention, link or format', async () => {
    const r = await ingest({ payload: payload(await make(1, 'Fountain @someone [x](https://evil.test) `rm`')) }, 12, load, now);
    const text = summary({ ...r, dropped: [`${plain('@someone [x](https://evil.test) `rm` $(id)')}: no`] }, 12);
    expect(text).not.toMatch(/@|\]\(|\$/);
  });
});
