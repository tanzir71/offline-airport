/* Writes public/data: index.json, manifest.json, hashed airport shards, country packs, reference data and stale.json. */
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { freshness, ttlFor } from '../src/lib/freshness';
import type { AirportIndex, AirportPack, Manifest, ManifestFile, TtlTable } from '../src/lib/types';
import { airports, countries, json, list, metaOf, recordsOf, ROOT } from './data';

const out = resolve(ROOT, 'public/data');
rmSync(out, { recursive: true, force: true });
const ttl = json<{ ttl: TtlTable }>('data/ttl.json').ttl;

function write(path: string, body: unknown): ManifestFile {
  const buf = Buffer.from(JSON.stringify(body));
  const file = resolve(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, buf);
  return { path, sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
}
const manifest: Manifest = { schema: 'oa-manifest/v1', generated: new Date().toISOString().slice(0, 10), sample: true, airports: {}, countries: {}, reference: {} };
const index: AirportIndex = { schema: 'oa-index/v1', sample: true, airports: [], ttl };
const nations = Object.fromEntries(countries().map((c) => [c.iso2, c]));
const stale: { record_id: string; field: string; status: string; check_date: string | null }[] = [];
const now = new Date();

for (const iata of airports()) {
  const meta = metaOf(iata);
  const records = recordsOf(iata);
  const pack: AirportPack = { schema: 'airport-pack/v1', meta, records };
  const sha = createHash('sha256').update(JSON.stringify(pack)).digest('hex');
  const file = write(`airports/${iata}.${sha.slice(0, 8)}.json`, pack);
  manifest.airports[iata] = { ...file, records: Object.keys(records).length, country: meta.country };
  index.airports.push({
    iata, name: meta.name, short_name: meta.short_name, city: meta.city, country: meta.country, country_name: nations[meta.country]!.name, tz: meta.tz,
    places: Object.values(records).filter((r) => r.lifecycle !== 'closed').length, bytes: file.bytes, same_city: meta.same_city,
  });
  for (const r of Object.values(records)) for (const [field, c] of Object.entries(r.claims)) {
    const f = freshness(c, ttlFor(ttl, r.category, field), now);
    if (f && f.status !== 'verified' && f.status !== 'aging') stale.push({ record_id: r.id, field, status: f.status, check_date: c.check_date });
  }
}
for (const c of Object.values(nations)) manifest.countries[c.iso2] = write(`country/${c.iso2}.json`, c);
for (const f of list('data/reference')) manifest.reference[f.replace('.json', '')] = write(`reference/${f}`, json(`data/reference/${f}`));
write('index.json', index);
write('stale.json', { sample: true, generated: manifest.generated, due: stale });
write('manifest.json', manifest);
console.log(`packs: ${index.airports.map((a) => `${a.iata} ${a.places} places ${(a.bytes / 1024).toFixed(0)} KB`).join(', ')}; ${stale.length} claims due`);
