/* Shared file access for the data scripts. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AirportMeta, AirportRecord, CountryPack } from '../src/lib/types';

export const ROOT = resolve(import.meta.dirname, '..');
export const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
export const json = <T>(p: string) => JSON.parse(read(p)) as T;
export const exists = (p: string) => existsSync(resolve(ROOT, p));
export const list = (p: string, ext = '.json') => (exists(p) ? readdirSync(resolve(ROOT, p)).filter((f) => f.endsWith(ext)).sort() : []);
export const airports = () => readdirSync(resolve(ROOT, 'data/airports')).filter((d) => /^[A-Z]{3}$/.test(d)).sort();
export const metaOf = (iata: string) => json<AirportMeta>(`data/airports/${iata}/_meta.json`);
export const categoryFiles = (iata: string) => list(`data/airports/${iata}`).filter((f) => f !== '_meta.json');
export function recordsOf(iata: string): Record<string, AirportRecord> {
  return Object.assign({}, ...categoryFiles(iata).map((f) => json<Record<string, AirportRecord>>(`data/airports/${iata}/${f}`)));
}
export const countries = () => list('data/country').map((f) => json<CountryPack>(`data/country/${f}`));
/** Canonical formatting. CI fails if a data file differs from it. */
export const format = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
