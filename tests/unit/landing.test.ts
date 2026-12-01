import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { boardRows, fillLanding } from '../../scripts/landing';
import { json, ROOT } from '../../scripts/data';
import type { TtlTable } from '../../src/lib/types';

const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const now = new Date('2026-12-01T12:00:00Z');

describe('landing page', () => {
  it('fills every slot and links to the repository it was built from', () => {
    const out = fillLanding(html, { repo: 'someone/their-airport', now });
    expect(out).not.toMatch(/\{\{|data-repo/);
    expect(out).toContain('href="https://github.com/someone/their-airport/fork"');
    expect(out).toContain('gh repo fork someone/their-airport --clone');
    expect(out).toContain('as of 1 DEC 2026');
  });
  it('leaves out repository links when there is no repository', () => {
    const out = fillLanding(html, { repo: null, now });
    expect(out).not.toMatch(/data-repo|https:\/\/github\.com/);
    expect(out).not.toContain('Fork on GitHub');
  });
  it('has no inline style or script, which the CSP would block', () => {
    const out = fillLanding(html, { repo: null, now });
    expect(out).not.toMatch(/ style="|<style|<script(?![^>]* src=)| on[a-z]+="/);
  });
  it('sorts the board by least fresh and says what is due', () => {
    const rows = boardRows(json<{ ttl: TtlTable }>('data/ttl.json').ttl, now);
    expect(rows.map((r) => r.pct)).toEqual(rows.map((r) => r.pct).sort((a, b) => a - b));
    expect(rows.find((r) => r.iata === 'IST')!.status).toBe('disputed');
    for (const r of rows) expect(r.next).toMatch(/^(\d+ DUE NOW|\d{1,2} [A-Z]{3}|NONE)$/);
    const later = boardRows(json<{ ttl: TtlTable }>('data/ttl.json').ttl, new Date('2028-12-01T12:00:00Z'));
    expect(later.every((r) => r.status === 'stale')).toBe(true);
  });
});
