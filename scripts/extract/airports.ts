/* Picks Tier 1: OurAirports large airports with scheduled service, ranked by Wikidata's latest passenger count.
   npm run extract:airports [-- --count 100]   writes data/tier1.json */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tzlookup from '@photostructure/tz-lookup';
import { format, ROOT } from '../data';
import { cached, parseCsv, qid, sparql } from './source';

export interface Tier1Airport {
  rank: number; iata: string; icao: string; name: string; city: string; country: string;
  lat: number; lon: number; website: string | null; wikipedia: string | null; wikidata: string;
  passengers: number; year: number; tz: string; ourairports_id: string;
}

const PILOTS = ['SIN', 'IST', 'LHR', 'DEL', 'PEK'];
const count = Number(process.argv[process.argv.indexOf('--count') + 1]) || 100;

const csv = parseCsv(await cached('ourairports/airports.csv', 'https://davidmegginson.github.io/ourairports-data/airports.csv'));
const large = csv.filter((a) => a.type === 'large_airport' && a.scheduled_service === 'yes' && /^[A-Z]{3}$/.test(a.iata_code ?? ''));
console.log(`OurAirports: ${csv.length} rows, ${large.length} large airports with scheduled service and an IATA code`);

// Latest yearly passenger count per airport, from 2022 on. Monthly figures and deprecated statements are left out.
const pax = await sparql('passengers', `SELECT ?item ?iata ?pax ?t WHERE {
  ?item wdt:P238 ?iata ; p:P3872 ?st .
  ?st ps:P3872 ?pax ; pq:P585 ?t ; pqv:P585/wikibase:timePrecision ?precision .
  FILTER(?precision <= 9)
  FILTER(YEAR(?t) >= 2022)
  FILTER NOT EXISTS { ?st wikibase:rank wikibase:DeprecatedRank }
}`);
const best = new Map<string, { item: string; pax: number; year: number }>();
for (const r of pax) {
  const iata = r.iata!.value, year = Number(r.t!.value.slice(0, 4)), n = Number(r.pax!.value);
  const cur = best.get(iata);
  if (!cur || year > cur.year || (year === cur.year && n > cur.pax)) best.set(iata, { item: qid(r.item!.value), pax: n, year });
}
const ranked = large.filter((a) => best.has(a.iata_code!)).map((a) => ({ a, w: best.get(a.iata_code!)! }))
  .sort((x, y) => y.w.pax - x.w.pax);
const pick = ranked.slice(0, count);
for (const p of PILOTS) if (!pick.some((x) => x.a.iata_code === p)) { const x = ranked.find((y) => y.a.iata_code === p); if (x) pick.push(x); }

// Time zones from the coordinates (OSM time-zone boundaries), checked against the IANA zones Wikidata links.
const tzRows = await sparql(`tz-${pick.length}`, `SELECT DISTINCT ?iata ?iana WHERE {
  VALUES ?iata { ${pick.map((x) => `"${x.a.iata_code}"`).join(' ')} }
  ?item wdt:P238 ?iata ; (wdt:P421|wdt:P931/wdt:P421) ?zone . ?zone wdt:P6687 ?iana .
}`);
const linked = new Map<string, string[]>();
for (const r of tzRows) linked.set(r.iata!.value, [...(linked.get(r.iata!.value) ?? []), r.iana!.value]);
const rules = (z: string) => [0, 3, 6, 9].map((m) => new Intl.DateTimeFormat('en-GB', { timeZone: z, timeZoneName: 'longOffset' }).format(new Date(Date.UTC(2026, m, 15)))).join();
const disagree: string[] = [];

const out: Tier1Airport[] = pick.map(({ a, w }, i) => {
  const zone = tzlookup(Number(a.latitude_deg), Number(a.longitude_deg));
  const wd = linked.get(a.iata_code!) ?? [];
  if (wd.length && !wd.some((z) => { try { return rules(z) === rules(zone); } catch { return false; } })) disagree.push(`${a.iata_code} ${zone} (Wikidata: ${wd.join(' ')})`);
  return {
    rank: i + 1, iata: a.iata_code!, icao: a.icao_code || a.gps_code || '', name: a.name!, city: a.municipality!, country: a.iso_country!,
    lat: Number(a.latitude_deg), lon: Number(a.longitude_deg), website: a.home_link || null, wikipedia: a.wikipedia_link || null, wikidata: w.item,
    passengers: w.pax, year: w.year, tz: zone, ourairports_id: a.id!,
  };
});
writeFileSync(resolve(ROOT, 'data/tier1.json'), format({
  note: 'Tier 1: OurAirports large airports with scheduled service, ranked by the latest yearly Wikidata passenger count (P3872) from 2022 on.',
  sources: { ourairports: 'https://davidmegginson.github.io/ourairports-data/airports.csv', wikidata: 'https://query.wikidata.org/' },
  generated: new Date().toISOString().slice(0, 10), airports: out,
}));
console.log(`${out.length} airports in ${new Set(out.map((a) => a.country)).size} countries; ${pax.length} passenger rows; time zones that disagree with Wikidata: ${disagree.join(', ') || 'none'}`);
console.log(out.slice(0, 12).map((a) => `${a.rank}. ${a.iata} ${(a.passengers / 1e6).toFixed(1)}M ${a.year}`).join(' · '));
