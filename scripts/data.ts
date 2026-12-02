/* Shared file access for the data scripts. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AirportMeta, AirportRecord, Claim, CountryPack } from '../src/lib/types';

export const ROOT = resolve(import.meta.dirname, '..');
/** Where the airport and country files live. The tests point it at the sample data in tests/fixtures/data. */
export const DATA = (process.env.OA_DATA ?? 'data').replace(/\\/g, '/').replace(/\/$/, '');
export const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
export const json = <T>(p: string) => JSON.parse(read(p)) as T;
export const exists = (p: string) => existsSync(resolve(ROOT, p));
export const list = (p: string, ext = '.json') => (exists(p) ? readdirSync(resolve(ROOT, p)).filter((f) => f.endsWith(ext)).sort() : []);
export const airports = () => readdirSync(resolve(ROOT, `${DATA}/airports`)).filter((d) => /^[A-Z]{3}$/.test(d)).sort();
export const metaOf = (iata: string) => json<AirportMeta>(`${DATA}/airports/${iata}/_meta.json`);
export const categoryFiles = (iata: string) => list(`${DATA}/airports/${iata}`).filter((f) => f !== '_meta.json');
/** Wi-Fi passwords that a venue posts publicly. They live in a file of their own so that taking one down never touches anything else. */
export type Secrets = Record<string, Claim>;
export const secretsPath = (iata: string) => `${DATA}/secrets/${iata}.wifi.json`;
export const secretsOf = (iata: string): Secrets => (exists(secretsPath(iata)) ? json<Secrets>(secretsPath(iata)) : {});
export function recordsOf(iata: string): Record<string, AirportRecord> {
  const recs: Record<string, AirportRecord> = Object.assign({}, ...categoryFiles(iata).map((f) => json<Record<string, AirportRecord>>(`${DATA}/airports/${iata}/${f}`)));
  for (const [id, c] of Object.entries(secretsOf(iata))) if (recs[id]) recs[id].claims.password = c;
  return recs;
}
/** The opposite of the merge above: what goes into the record, and what goes into the secrets file. */
export function splitSecrets(recs: Record<string, AirportRecord>): { records: Record<string, AirportRecord>; secrets: Secrets } {
  const records = structuredClone(recs);
  const secrets: Secrets = {};
  for (const id of Object.keys(records).sort()) {
    const p = records[id]!.claims.password;
    if (!p || p.value === null) continue;
    secrets[id] = p;
    records[id]!.claims.password = { ...p, value: null, status: 'not_applicable', check_date: null, evidence: [] };
  }
  return { records, secrets };
}
export const countries = () => list(`${DATA}/country`).map((f) => json<CountryPack>(`${DATA}/country/${f}`));
/** Canonical formatting. CI fails if a data file differs from it. */
export const format = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
