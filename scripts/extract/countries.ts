/* Country packs for the Tier 1 countries: emergency numbers, plugs and mains voltage from Wikidata, currency from Wikidata,
   names and the main language from the CLDR data that ships with Node. SIM rules, ride-hailing, tipping and phrases are
   left for someone to check. An existing pack is only added to, never overwritten.
   npm run extract:countries */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Claim, CountryPack, Evidence } from '../../src/lib/types';
import { DATA, exists, format, json, ROOT } from '../data';
import type { Tier1Airport } from './airports';
import { qid, sparql } from './source';

const tier1 = json<{ airports: Tier1Airport[] }>('data/tier1.json').airports;
const isos = [...new Set(tier1.map((a) => a.country))].sort();
const rows = await sparql(`countries-${isos.length}`, `SELECT ?iso ?country ?demonym ?cur ?em ?emRank ?forLabel ?plugLabel ?plugType ?volt WHERE {
  VALUES ?iso { ${isos.map((x) => `"${x}"`).join(' ')} }
  ?country wdt:P297 ?iso .
  OPTIONAL { ?country wdt:P1549 ?demonym FILTER(LANG(?demonym) = 'en') }
  OPTIONAL { ?country wdt:P38 ?c . ?c wdt:P498 ?cur }
  OPTIONAL { ?country p:P2852 ?es . ?es ps:P2852 ?emItem ; wikibase:rank ?emRank . ?emItem rdfs:label ?em FILTER(LANG(?em) = 'en')
             FILTER(?emRank != wikibase:DeprecatedRank) OPTIONAL { ?es pq:P366|pq:P518|pq:P642 ?for } }
  OPTIONAL { ?country wdt:P2853 ?plug . OPTIONAL { ?plug skos:altLabel ?plugType FILTER(LANG(?plugType) = 'en' && REGEX(?plugType, '^Type [A-O]$')) } }
  OPTIONAL { ?country wdt:P2884 ?volt }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`);

const SERVICE: [RegExp, string][] = [[/^(emergency|emergency service)$/i, 'emergency'], [/^police$/i, 'police'], [/fire ?(department|fighter)|^fire$|firefighter/i, 'fire'], [/medical|ambulance/i, 'ambulance']];
/** Which number the emergency button dials: one every phone knows, then the general number, then ambulance, police, fire. */
const ORDER = ['dial', 'emergency', 'ambulance', 'police', 'fire', 'unqualified', 'other'];
const today = new Date().toISOString().slice(0, 10);
const now = new Date().toISOString();
const region = new Intl.DisplayNames(['en'], { type: 'region' });
const langName = new Intl.DisplayNames(['en'], { type: 'language' });
const VERIFIER = { kind: 'agent' as const, name: 'wikidata-extract' };
let wrote = 0, kept = 0;

for (const iso of isos) {
  const r = rows.filter((x) => x.iso?.value === iso);
  const item = qid(r[0]?.country?.value ?? '');
  if (!item) { console.log(`${iso}: not on Wikidata`); continue; }
  const pick = <T>(f: (x: (typeof r)[number]) => T | undefined) => [...new Set(r.map(f).filter((v): v is T => v !== undefined && v !== ''))];
  // Emergency numbers, labelled as Wikidata qualifies them ("emergency" when it does not), in the order of ORDER.
  const nums = new Map<string, { for: Set<string>; other: Set<string>; preferred: boolean }>();
  for (const x of r) {
    const n = x.em?.value;
    if (!n || !/^\d{2,4}$/.test(n)) continue;
    const e = nums.get(n) ?? nums.set(n, { for: new Set(), other: new Set(), preferred: false }).get(n)!;
    if (x.emRank?.value.endsWith('PreferredRank')) e.preferred = true;
    const label = x.forLabel?.value;
    if (!label) continue;
    const s = SERVICE.find(([re]) => re.test(label))?.[1];
    if (s) e.for.add(s); else e.other.add(label);
  }
  const klass = (number: string, e: { for: Set<string>; other: Set<string>; preferred: boolean }) => e.preferred ? -1
    : number === '112' || number === '911' ? 0
    : Math.min(...[...e.for].map((f) => ORDER.indexOf(f)), e.for.size || e.other.size ? ORDER.indexOf('other') : ORDER.indexOf('unqualified'));
  const emergency = [...nums].map(([number, e]) => ({ number, for: e.for.size ? [...e.for].sort().join(', ') : e.other.size ? [...e.other].sort().slice(0, 2).join(', ') : 'emergency', k: klass(number, e) }))
    .sort((a, b) => a.k - b.k || a.number.localeCompare(b.number, 'en', { numeric: true }))
    .map(({ number, for: f }) => ({ number, for: f }));
  const plugs = pick((x) => x.plugType?.value).sort();
  const plugNames = plugs.length ? plugs : pick((x) => x.plugLabel?.value).sort();
  const volts = pick((x) => x.volt?.value).map((v) => `${Math.round(Number(v))} V`);
  const currency = pick((x) => x.cur?.value).find((c) => { try { new Intl.NumberFormat('en', { style: 'currency', currency: c }); return true; } catch { return false; } });
  const demonyms = pick((x) => x.demonym?.value);
  const demonym = demonyms.filter((d) => /(ese|ish|ian|an|ic|ch|i)$/.test(d)).sort((a, b) => a.length - b.length)[0] ?? demonyms[0] ?? region.of(iso)!;
  const loc = new Intl.Locale(`und-${iso}`).maximize();
  const code = loc.language;
  const dir = ((new Intl.Locale(code) as unknown as { getTextInfo?: () => { direction: string }; textInfo?: { direction: string } }).getTextInfo?.() ?? (new Intl.Locale(code) as unknown as { textInfo?: { direction: string } }).textInfo)?.direction === 'rtl' ? 'rtl' : 'ltr';
  if (!emergency.length || !plugNames.length || !currency) { console.log(`${iso}: missing ${[!emergency.length && 'emergency', !plugNames.length && 'plugs', !currency && 'currency'].filter(Boolean).join(', ')} on Wikidata, skipped`); continue; }

  const url = `https://www.wikidata.org/wiki/${item}`;
  const emText = emergency.map((e) => `${e.number} (${e.for})`).join('; ');
  const plugText = `${plugNames.join(', ')}${volts.length ? `, ${volts.join(' or ')}` : ''}`;
  const ev = (quote: string, snippet: string): Evidence => ({ url, archived_url: null, archive_status: 'not_archived', retrieved_at: now, quote, quote_lang: 'en', snippet, method: 'wikidata', verifier: VERIFIER });
  const claim = (value: Claim['value'], key: string): Claim => ({ value, rank: 'preferred', status: 'verified', check_date: today, evidence: [key] });
  const pack: CountryPack = {
    iso2: iso, name: region.of(iso)!, demonym, currency, language: { code, name: langName.of(code)!, dir }, essentials: `${emergency[0]!.number}, plugs`,
    claims: { emergency: claim(emergency, 'ev1'), plugs: claim(plugText, 'ev2') },
    phrases: [],
    evidence: {
      ev1: ev(`emergency phone number: ${emText}`.slice(0, 300), `emergency phone number: ${emText}`),
      ev2: ev(`electrical plug type: ${plugNames.join(', ')}`.slice(0, 300), `electrical plug type: ${plugNames.join(', ')}; mains voltage: ${volts.join(', ') || 'not given'}`),
    },
  };
  const file = `${DATA}/country/${iso}.json`;
  if (exists(file)) {
    const old = json<CountryPack>(file);
    // Keep everything already there; add only claims it does not have yet.
    const next: CountryPack = { ...old, claims: { ...old.claims }, evidence: { ...old.evidence } };
    let n = Object.keys(old.evidence).length;
    for (const [f, c] of Object.entries(pack.claims)) {
      if (next.claims[f]) continue;
      const k = `ev${++n}`;
      next.evidence[k] = pack.evidence[c.evidence[0]!]!;
      next.claims[f] = { ...c, evidence: [k] };
    }
    writeFileSync(resolve(ROOT, file), format(next));
    kept++;
  } else {
    mkdirSync(resolve(ROOT, `${DATA}/country`), { recursive: true });
    writeFileSync(resolve(ROOT, file), format(pack));
    wrote++;
  }
  console.log(`${iso} ${pack.name}: ${emText} · ${plugText} · ${currency} · ${code} ${dir}`);
}
console.log(`${wrote} new country packs, ${kept} kept and added to`);
