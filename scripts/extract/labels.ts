/* English labels from Wikidata for the networks, operators and brands the extracts name by Wikidata id
   ("广州地铁运营集团有限公司" carries operator:wikidata=Q…, whose English label is the name a traveller reads).
   Wikidata is CC0. npm run extract:labels   writes .cache/wikidata/labels.json, which extract:build reads. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { RELEASE } from './overture';
import { cachePath, qid, sparql } from './source';

export const LABELS = cachePath('wikidata/labels.json');
const KEYS = ['network:wikidata', 'operator:wikidata', 'brand:wikidata'];
export const ids = (v: string | null | undefined) => (v ?? '').split(';').map((s) => s.trim()).filter((s) => /^Q\d+$/.test(s));

/** Every Wikidata id named by an OSM tag or an Overture brand in the cached extracts. */
function wanted(): string[] {
  const dir = cachePath(`overture/${RELEASE}`);
  const out = new Set<string>();
  for (const f of existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : []) {
    const x = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as { pois?: { tags: { key: string; value: string }[] }[]; places?: { brand_wikidata?: string | null }[] };
    for (const p of x.pois ?? []) for (const t of p.tags) if (KEYS.includes(t.key)) ids(t.value).forEach((q) => out.add(q));
    for (const p of x.places ?? []) ids(p.brand_wikidata).forEach((q) => out.add(q));
  }
  return [...out].sort();
}

/** Operator, network and brand names in another script that carry no English and no Wikidata id ("東京モノレール"). */
function unnamed(): string[] {
  const dir = cachePath(`overture/${RELEASE}`);
  const out = new Set<string>();
  for (const f of existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : []) {
    const x = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as { pois?: { tags: { key: string; value: string }[] }[] };
    for (const p of x.pois ?? []) for (const t of p.tags) {
      if (['network', 'operator', 'brand'].includes(t.key)) t.value.split(/[;,、]/).map((s) => s.trim()).filter((s) => FOREIGN.test(s) && s.length <= 60).forEach((s) => out.add(s));
    }
  }
  return [...out].sort();
}
const FOREIGN = /(?=\p{L})\P{Script=Latin}/u;
/** The Wikidata languages a label in this script is likely written in. */
const langsOf = (s: string) => (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? ['ja'] : /\p{Script=Hangul}/u.test(s) ? ['ko'] : /\p{Script=Han}/u.test(s) ? ['zh', 'zh-hans', 'zh-hant', 'zh-tw', 'ja']
  : /\p{Script=Cyrillic}/u.test(s) ? ['ru', 'uk'] : /\p{Script=Thai}/u.test(s) ? ['th'] : /\p{Script=Arabic}/u.test(s) ? ['ar'] : /\p{Script=Greek}/u.test(s) ? ['el'] : ['mul']);

if (process.argv[1]?.endsWith('labels.ts')) {
  const all = wanted();
  const labels: Record<string, string> = {};
  for (let i = 0; i < all.length; i += 250) {
    const batch = all.slice(i, i + 250);
    const key = createHash('sha256').update(batch.join(',')).digest('hex').slice(0, 12);
    const rows = await sparql(`labels-${key}`, `SELECT ?item ?label WHERE { VALUES ?item { ${batch.map((q) => `wd:${q}`).join(' ')} } ?item rdfs:label ?label . FILTER(LANG(?label) = "en") }`);
    for (const r of rows) if (r.item && r.label) labels[qid(r.item.value)] = r.label.value;
  }
  // Names with no id: "name:<text>" points at the one Wikidata item labelled exactly so, whose English label is stored under its id.
  // Two items with that label (or none with English), and the name stays as it is. Only an organisation, a public transport
  // system or a railway line counts: "Εθνική Τράπεζα" is also the label of a listed building in Athens.
  const names = unnamed();
  const lit = (s: string) => JSON.stringify(s);
  for (let i = 0; i < names.length; i += 40) {
    const batch = names.slice(i, i + 40);
    const key = createHash('sha256').update(batch.join(',')).digest('hex').slice(0, 12);
    const rows = await sparql(`names-kind-${key}`, `SELECT DISTINCT ?s ?item ?en WHERE { VALUES ?s { ${batch.flatMap((s) => langsOf(s).map((l) => `${lit(s)}@${l}`)).join(' ')} }
      ?item rdfs:label ?s . ?item rdfs:label ?en . FILTER(LANG(?en) = "en")
      VALUES ?kind { wd:Q43229 wd:Q178512 wd:Q1148191 wd:Q728937 } ?item wdt:P31/wdt:P279* ?kind }`);
    const by = new Map<string, Map<string, string>>();
    for (const r of rows) if (r.s && r.item && r.en) by.set(r.s.value, (by.get(r.s.value) ?? new Map()).set(qid(r.item.value), r.en.value));
    for (const [s, items] of by) if (items.size === 1) { const [q, en] = [...items][0]!; labels[`name:${s}`] = q; labels[q] ??= en; }
  }
  labels._retrieved = new Date().toISOString().slice(0, 19) + 'Z';
  writeFileSync(LABELS, `${JSON.stringify(labels, null, 1)}\n`);
  console.log(`${all.filter((q) => labels[q]).length} of ${all.length} Wikidata ids have an English label; ${Object.keys(labels).filter((k) => k.startsWith('name:')).length} of ${names.length} names without one match a single Wikidata organisation or transport system`);
}
