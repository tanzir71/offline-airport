/* Reads what lies inside each Tier 1 airport from Overture Maps: the OSM airport polygon, OSM amenities with their raw tags,
   terminal buildings and Overture places. Range reads on the public GeoParquet files, no bulk download.
   npm run extract:overture [-- SIN LHR] [-- --shard 0/3 --threads 16] [-- --parts none --force]   writes .cache/overture/<release>/<IATA>.json */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { json } from '../data';
import type { Tier1Airport } from './airports';
import { cachePath } from './source';

export const RELEASE = '2026-11-18.0';
const S3 = `s3://overturemaps-us-west-2/release/${RELEASE}`;
const src = (theme: string, type: string) => `read_parquet('${S3}/theme=${theme}/type=${type}/*', hive_partitioning=1)`;
export const outPath = (iata: string) => cachePath(`overture/${RELEASE}/${iata}.json`);

/** OSM classes in Overture's infrastructure layer that a traveller looks for, or that tell us gates and stations. */
const INFRA = ['toilets', 'atm', 'drinking_water', 'airport_gate', 'railway_station', 'subway_station', 'light_rail_station', 'monorail_station',
  'tram_stop', 'bus_station', 'taxi', 'information', 'charging_station', 'shower', 'luggage_locker', 'bureau_de_change', 'place_of_worship', 'pharmacy'];
const TRANSIT = ['railway_station', 'subway_station', 'light_rail_station', 'monorail_station', 'tram_stop', 'bus_station', 'taxi'];
const AIRPORT = ['international_airport', 'airport', 'regional_airport', 'airfield', 'aerodrome'];
/** Terminal-like building names, in English and in the scripts the Tier 1 airports sign in (ターミナル, 航站楼, 航廈, 터미널). */
const TERMINAL_RX = '(?i)(terminal|satellite|concourse|midfield|pier [a-z0-9]|\\bT[0-9]\\b|ターミナル|航站楼|航廈|航厦|터미널)';
const TERMINAL = `(regexp_matches(names.primary, '${TERMINAL_RX}') OR regexp_matches(coalesce(names.common['en'], ''), '${TERMINAL_RX}'))`;
const TAGS = ['name', 'name:en', 'ref', 'level', 'level:ref', 'opening_hours', 'operator', 'brand', 'network', 'fee', 'access', 'wheelchair',
  'changing_table', 'diaper', 'unisex', 'female', 'male', 'description', 'note', 'cash_in', 'currency:others', 'drinking_water', 'bottle',
  'aeroway', 'amenity', 'railway', 'station', 'public_transport', 'highway', 'terminal', 'iata', 'icao', 'religion', 'socket', 'fee:amount', 'charge', 'website',
  // English for names written in another script: the mapper's own English, or a Wikidata item whose English label we look up.
  'int_name', 'official_name:en', 'network:en', 'operator:en', 'brand:en', 'network:wikidata', 'operator:wikidata', 'brand:wikidata', 'cuisine',
  // The day a mapper confirmed the place on the ground, which can be newer than the last edit.
  'check_date', 'survey:date', 'survey_date', 'check_date:opening_hours'];

interface Row { [k: string]: unknown }
const PROFILE = !!process.env.OA_PROFILE;
/** OA_PROFILE=1 prints how long each query takes. */
const took = (t: number, sql: string) => { if (PROFILE) console.log(`  ${Date.now() - t} ms  ${sql.replace(/\s+/g, ' ').slice(0, 90)}`); };
const rows = async (c: DuckDBConnection, sql: string) => { const t = Date.now(); const r = (await c.runAndReadAll(sql)).getRowObjectsJson() as Row[]; took(t, sql); return r; };
const run = async (c: DuckDBConnection, sql: string) => { const t = Date.now(); await c.run(sql); took(t, sql); };
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The infrastructure layer (airport polygon, gates, amenities) is always read. Buildings and places can be taken from an earlier extract. */
export type Part = 'buildings' | 'places';
export async function extract(c: DuckDBConnection, a: Tier1Airport, parts: Part[] = ['buildings', 'places'], prev?: { terminals?: Row[]; places?: Row[] }) {
  const dLat = 0.15, dLon = 0.15 / Math.cos((a.lat * Math.PI) / 180);
  const box = (w: number, s: number, e: number, n: number) => `bbox.xmin < ${e} AND bbox.xmax > ${w} AND bbox.ymin < ${n} AND bbox.ymax > ${s}`;
  const t = `i_${a.iata}`;
  const tagList = `map_from_entries(list_filter(map_entries(source_tags), lambda x: list_contains([${TAGS.map(lit).join(',')}], x.key)))`;
  // Overture moves OSM's name:en out of source_tags into names.common, so it is read from there.
  await run(c, `CREATE OR REPLACE TEMP TABLE ${t} AS SELECT id, subtype, class, names.primary AS name, names.common['en'] AS name_en, geometry, ${tagList} AS tags,
    sources[1].record_id AS rid, sources[1].update_time AS updated, sources[1].dataset AS dataset
    FROM ${src('base', 'infrastructure')} WHERE ${box(a.lon - dLon, a.lat - dLat, a.lon + dLon, a.lat + dLat)}
    AND (subtype = 'airport' AND class IN (${[...AIRPORT, 'airport_gate', 'military_airport'].map(lit).join(',')}) OR class IN (${INFRA.map(lit).join(',')}))`);

  // The airport polygon: the one tagged with this IATA or ICAO code, else the largest civil one under the OurAirports point.
  const pt = `ST_Point(${a.lon}, ${a.lat})`;
  const cands = await rows(c, `SELECT id, class, name, rid, updated, tags['iata'] AS iata, tags['icao'] AS icao, ST_Area_Spheroid(geometry) AS m2,
    ST_Contains(geometry, ${pt}) AS has_point FROM ${t} WHERE subtype = 'airport' AND class <> 'airport_gate' AND ST_GeometryType(geometry) IN ('POLYGON', 'MULTIPOLYGON')`);
  const tagged = cands.filter((r) => r.iata === a.iata || (a.icao && r.icao === a.icao)).sort((x, y) => Number(y.m2) - Number(x.m2));
  const under = cands.filter((r) => r.has_point && r.class !== 'military_airport').sort((x, y) => Number(y.m2) - Number(x.m2));
  const aero = tagged[0] ?? under[0];
  if (!aero) return { iata: a.iata, release: RELEASE, error: 'No airport polygon in Overture near the OurAirports point', candidates: cands.length };
  const g = `g_${a.iata}`;
  await run(c, `CREATE OR REPLACE TEMP TABLE ${g} AS SELECT geometry AS geom, ST_Buffer(geometry, 0.004) AS near FROM ${t} WHERE id = ${lit(String(aero.id))}`);
  const [bb] = await rows(c, `SELECT ST_XMin(geom) w, ST_YMin(geom) s, ST_XMax(geom) e, ST_YMax(geom) n, ST_AsText(ST_SimplifyPreserveTopology(geom, 0.0003)) wkt FROM ${g}`);
  const [w, s, e, n] = [bb!.w, bb!.s, bb!.e, bb!.n].map(Number) as [number, number, number, number];

  let terminals = prev?.terminals ?? [];
  if (parts.includes('buildings')) {
    const b = `b_${a.iata}`;
    await run(c, `CREATE OR REPLACE TEMP TABLE ${b} AS SELECT id, names.primary AS name, names.common['en'] AS name_en, subtype, class, level, height, geometry,
      sources[1].record_id AS rid, sources[1].dataset AS dataset FROM ${src('buildings', 'building')}, ${g}
      WHERE ${box(w, s, e, n)} AND names.primary IS NOT NULL AND ${TERMINAL} AND ST_Intersects(geometry, ${g}.geom)`);
    terminals = await rows(c, `SELECT id, name, name_en, subtype, class, rid, dataset, round(ST_Area_Spheroid(geometry)) AS m2,
      ST_AsText(ST_SimplifyPreserveTopology(geometry, 0.00005)) AS wkt FROM ${b} ORDER BY m2 DESC`);
    await run(c, `DROP TABLE ${b}`);
  }

  // Which terminal a point lies in is worked out later, in build.ts, against the terminal shapes above.
  const pois = await rows(c, `SELECT id, class, name, name_en, tags, rid, updated, dataset, round(ST_Y(ST_Centroid(geometry)), 6) AS lat, round(ST_X(ST_Centroid(geometry)), 6) AS lon
    FROM ${t}, ${g}
    WHERE class IN (${INFRA.map(lit).join(',')}, 'airport_gate') AND (ST_Intersects(geometry, ${g}.geom) OR (class IN (${TRANSIT.map(lit).join(',')}) AND ST_Intersects(geometry, ${g}.near)))`);

  const places = !parts.includes('places') ? prev?.places ?? [] : await rows(c, `SELECT p.id, p.names.primary AS name, p.names.common['en'] AS name_en, p.brand.wikidata AS brand_wikidata, p.basic_category, p.taxonomy.primary AS primary_category, p.taxonomy.hierarchy AS hierarchy,
    round(p.confidence, 3) AS confidence, p.operating_status, p.websites[1] AS website, p.brand.names.primary AS brand,
    list_transform(p.sources, lambda x: {'dataset': x.dataset, 'record_id': x.record_id, 'update_time': x.update_time}) AS sources,
    round(ST_Y(p.geometry), 6) AS lat, round(ST_X(p.geometry), 6) AS lon
    FROM ${src('places', 'place')} p, ${g} WHERE ${box(w, s, e, n)} AND ST_Intersects(p.geometry, ${g}.geom) AND p.confidence >= 0.5
    AND coalesce(p.operating_status, 'open') = 'open'`);
  for (const x of [t, g]) await run(c, `DROP TABLE ${x}`);
  return {
    iata: a.iata, release: RELEASE, extracted: new Date().toISOString(),
    aerodrome: { id: aero.id, name: aero.name, class: aero.class, rid: aero.rid, updated: aero.updated, iata: aero.iata ?? null, icao: aero.icao ?? null, m2: Math.round(Number(aero.m2)), bbox: [w, s, e, n], wkt: bb!.wkt },
    terminals, pois, places,
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const jobs = Number(args[args.indexOf('--jobs') + 1]) || 1;
  const only = args.filter((x) => /^[A-Z]{3}$/.test(x));
  const force = args.includes('--force');
  const tier1 = json<{ airports: Tier1Airport[] }>('data/tier1.json').airports;
  // --shard 1/3 takes every third airport from the second. Queries in parallel inside one DuckDB stall each other, so parallel runs are separate processes.
  const shard = /^(\d+)\/(\d+)$/.exec(args[args.indexOf('--shard') + 1] ?? '');
  const todo = tier1.filter((a) => (only.length ? only.includes(a.iata) : true) && (force || !existsSync(outPath(a.iata))))
    .filter((_, i) => !shard || i % Number(shard[2]) === Number(shard[1]));
  mkdirSync(cachePath(`overture/${RELEASE}`), { recursive: true });
  // Reads wait on the network more than the CPU, so more threads than cores keeps more range requests in flight.
  const threads = Number(args[args.indexOf('--threads') + 1]) || 32;
  const db = await DuckDBInstance.create(':memory:', { threads: String(threads) });
  const setup = await db.connect();
  await setup.run("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs; SET s3_region = 'us-west-2'; SET geometry_always_xy = true; SET enable_http_metadata_cache = true; SET parquet_metadata_cache = true;");
  // --parts none refreshes the infrastructure layer only and keeps buildings and places from the cached extract; --parts buildings adds those.
  const partsArg = args.includes('--parts') ? args[args.indexOf('--parts') + 1] ?? '' : 'buildings,places';
  const parts = partsArg.split(',').filter((p): p is Part => p === 'buildings' || p === 'places');
  console.log(`${todo.length} airports to read from Overture ${RELEASE} with ${jobs} workers and ${threads} threads; layers: infrastructure ${parts.join(' ')}`);
  // The first query of a theme reads every file footer (about 3 minutes for the 512 building files). Do it once, before the workers share the cache.
  const themes = [['base', 'infrastructure'], ['places', 'place'], ['buildings', 'building']] as const;
  for (const [theme, type] of themes.filter(([th]) => th === 'base' || parts.includes(th === 'places' ? 'places' : 'buildings'))) {
    const t0 = Date.now();
    await setup.run(`SELECT count(*) FROM ${src(theme, type)} WHERE bbox.xmin < 0.001 AND bbox.xmax > 0 AND bbox.ymin < 0.001 AND bbox.ymax > 0`);
    console.log(`${theme}/${type}: file footers cached (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  let next = 0;
  const worker = async () => {
    const c = await db.connect();
    await c.run('LOAD spatial; LOAD httpfs; SET geometry_always_xy = true;');
    for (let a = todo[next++]; a; a = todo[next++]) {
      const t0 = Date.now();
      for (let attempt = 1; ; attempt++) {
        try {
          const prev = parts.length < 2 && existsSync(outPath(a.iata)) ? JSON.parse(readFileSync(outPath(a.iata), 'utf8')) : undefined;
          if (parts.length < 2 && !prev?.pois) { console.log(`${a.iata} skipped: no earlier extract to keep buildings and places from`); break; }
          const out = await extract(c, a, parts, prev);
          writeFileSync(outPath(a.iata), JSON.stringify(out));
          const o = out as { pois?: unknown[]; places?: unknown[]; terminals?: unknown[]; error?: string };
          console.log(`${a.iata} ${o.error ?? `${o.pois?.length} OSM, ${o.places?.length} places, ${o.terminals?.length} terminal buildings`} (${Math.round((Date.now() - t0) / 1000)} s)`);
          break;
        } catch (err) {
          if (attempt >= 3) { console.log(`${a.iata} failed: ${(err as Error).message.slice(0, 300)}`); break; }
        }
      }
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  const done = tier1.filter((a) => existsSync(outPath(a.iata)));
  const failed = done.filter((a) => (JSON.parse(readFileSync(outPath(a.iata), 'utf8')) as { error?: string }).error).map((a) => a.iata);
  console.log(`Done: ${done.length} of ${tier1.length} cached; without an airport polygon: ${failed.join(' ') || 'none'}`);
}
