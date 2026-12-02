/* npm run validate [-- --base-ref origin/main] [-- --report report.json] */
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATEGORIES, type AirportRecord, type ChangeSet } from '../src/lib/types';
import { changeSetNotices, evidenceNotices, parseChangeSet, recordNotices, textNotices, type Notice } from '../src/lib/checks';
import { airports, categoryFiles, countries, DATA, exists, format, json, list, metaOf, read, recordsOf, ROOT, secretsOf, secretsPath } from './data';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const notices: Notice[] = [];
const err = (code: string, where: string, message: string) => notices.push({ code, level: 'error', where, message });

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true, strictRequired: false, strictTypes: false });
addFormats(ajv);
for (const s of list('schema')) ajv.addSchema(json(`schema/${s}`));
function schema(name: string, data: unknown, where: string): void {
  const v = ajv.getSchema(`${name}.schema.json`)!;
  if (!v(data)) for (const e of v.errors ?? []) err('E_SCHEMA', `${where}${e.instancePath}`, `${e.message} ${JSON.stringify(e.params)}`);
}
function canonical(path: string): void {
  if (read(path).replace(/\r\n/g, '\n') !== format(json(path))) err('E_FORMAT', path, 'Not in canonical format (2-space JSON, trailing newline)');
}

let places = 0;
for (const iata of airports()) {
  const dir = `${DATA}/airports/${iata}`;
  const meta = metaOf(iata);
  canonical(`${dir}/_meta.json`);
  schema('airport-meta', meta, `${dir}/_meta.json`);
  notices.push(...textNotices(`${dir}/_meta.json`, meta));
  if (meta.iata !== iata) err('E_ID_MISMATCH', dir, 'Folder and iata differ');
  const secrets = secretsOf(iata);
  if (exists(secretsPath(iata))) canonical(secretsPath(iata));
  const files = categoryFiles(iata);
  for (const c of CATEGORIES) if (!files.includes(`${c}.json`)) err('E_CATEGORY_MISSING', dir, `No ${c}.json`);
  for (const f of files) {
    const path = `${dir}/${f}`;
    canonical(path);
    const recs = json<Record<string, AirportRecord>>(path);
    if (f === 'wifi_network.json') {
      for (const r of Object.values(recs)) if ((r.claims.password?.value ?? null) !== null) err('E_SECRET_INLINE', r.id, `A posted password belongs in ${secretsPath(iata)}`);
      for (const [id, c] of Object.entries(secrets)) {
        if (!recs[id]) err('E_REF', secretsPath(iata), `${id} does not exist`);
        else recs[id]!.claims.password = c;
      }
    }
    const ids = Object.keys(recs);
    if (ids.join() !== [...ids].sort().join()) err('E_FORMAT', path, 'Record ids are not sorted');
    const names = new Map<string, string>();
    for (const [id, r] of Object.entries(recs)) {
      places++;
      schema('record', r, id);
      if (r.id !== id) err('E_ID_MISMATCH', id, 'Key and id differ');
      if (`${r.category}.json` !== f) err('E_CATEGORY_FILE', id, `Belongs in ${r.category}.json`);
      if (Object.keys(r.claims).length) notices.push(...recordNotices(r, meta));
      const l = r.location;
      // Coordinates, when known, tell two unnamed toilets in one terminal apart (to about 11 m), and the sign text two
      // food-court stalls that are both a "Japanese restaurant" in English.
      const key = `${r.name.value.toLowerCase()}|${r.name.local ?? ''}|${l.terminal}|${l.level}|${l.near ?? l.zone_text}|${l.geo ? `${l.geo.lat.toFixed(4)},${l.geo.lon.toFixed(4)}` : ''}`;
      if (names.has(key)) notices.push({ code: 'W_DUPLICATE', level: 'warning', where: id, message: `Looks the same as ${names.get(key)}` });
      names.set(key, id);
    }
  }
  const recs = recordsOf(iata);
  const ref = (id: string, field: string | null, where: string) => {
    if (!recs[id]) err('E_REF', where, `${id} does not exist`);
    else if (field && !recs[id]!.claims[field]) err('E_REF', where, `${id} has no ${field}`);
  };
  for (const s of meta.arrival_card?.steps ?? []) for (const r of s.refs) ref(r.record_id, r.field, `${dir} arrival ${s.kind}`);
  if (meta.night_plan?.last_train) ref(meta.night_plan.last_train.ref.record_id, meta.night_plan.last_train.ref.field, `${dir} night`);
  for (const a of meta.night_plan?.alternatives ?? []) ref(a.record_id, null, `${dir} night`);
  for (const id of [...(meta.night_plan?.open_all_night ?? []), ...(meta.nearest ?? [])]) ref(id, null, dir);
  const base = arg('--base-ref');
  if (base) for (const f of files) {
    let old: string;
    try { old = execFileSync('git', ['show', `${base}:${dir}/${f}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { continue; }
    for (const id of Object.keys(JSON.parse(old))) if (!recs[id]) err('E_ID_DELETED', id, 'Records are never deleted. Use set_lifecycle.');
  }
}
for (const c of countries()) {
  const path = `${DATA}/country/${c.iso2}.json`;
  canonical(path);
  schema('country', c, path);
  notices.push(...textNotices(path, c));
  for (const [k, ev] of Object.entries(c.evidence)) notices.push(...evidenceNotices(`${path}@${k}`, ev));
  for (const [f, cl] of Object.entries(c.claims)) for (const k of cl.evidence) if (!c.evidence[k]) err('E_EVIDENCE_DANGLING', `${path}#${f}`, `Evidence ${k} does not exist`);
}
for (const iata of airports()) {
  const iso = metaOf(iata).country;
  if (!countries().some((c) => c.iso2 === iso)) err('E_REF', iata, `No ${DATA}/country/${iso}.json`);
}
const baseRef = arg('--base-ref');
if (baseRef) {
  const was = execFileSync('git', ['ls-tree', '-d', '--name-only', baseRef, `${DATA}/airports/`], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const d of was) if (!exists(d)) err('E_ID_DELETED', d, 'An airport is never deleted');
}
let sets = 0;
const known = new Set(airports());
for (const iata of exists('patches') ? readdirSync(resolve(ROOT, 'patches')).sort() : []) {
  if (!known.has(iata)) { err('E_AIRPORT_UNKNOWN', `patches/${iata}`, 'Not an airport in data/airports'); continue; }
  for (const f of readdirSync(resolve(ROOT, 'patches', iata)).sort()) {
    sets++;
    const path = `patches/${iata}/${f}`;
    if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]*\.json$/.test(f)) { err('E_PATCH_NAME', path, 'Name it YYYY-MM-DD-agent.json'); continue; }
    let cs: ChangeSet;
    try { cs = json<ChangeSet>(path); } catch { err('E_JSON', path, 'Not readable as JSON'); continue; }
    schema('changeset', cs, path);
    const parsed = parseChangeSet(cs);
    notices.push(...parsed.notices.map((n) => ({ ...n, where: `${path}${n.where}` })));
    if (!parsed.changeSet) continue;
    if (parsed.changeSet.airport !== iata) err('E_ID_MISMATCH', path, `In the folder for ${iata}, but about ${parsed.changeSet.airport}`);
    notices.push(...changeSetNotices(parsed.changeSet, metaOf(iata), recordsOf(iata)).map((n) => ({ ...n, where: `${path} ${n.where}` })));
  }
}

const errors = notices.filter((n) => n.level === 'error');
const report = arg('--report');
if (report) writeFileSync(report, format({ ok: !errors.length, notices }));
for (const n of notices) if (n.level === 'error' || process.argv.includes('--verbose')) console.log(`${n.code}  ${n.where}  ${n.message}`);
console.log(`${airports().length} airports, ${places} records, ${countries().length} countries, ${sets} change sets: ${errors.length} errors, ${notices.length - errors.length} warnings`);
process.exit(errors.length ? 1 : 0);
