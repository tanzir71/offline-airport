/* Turns the Overture extracts in .cache/ into airport records and meta. Only adds: a record id that exists is never touched,
   and terminals, levels and gates already in _meta.json stay. Arrival cards and night plans are left as they are.
   npm run extract:build [-- SIN LHR] */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stripHidden } from '../../src/lib/checks';
import { CATEGORIES, type AirportMeta, type AirportRecord, type Category, type Claim, type Evidence } from '../../src/lib/types';
import { DATA, exists, format, json, ROOT } from '../data';
import type { Tier1Airport } from './airports';
import { ids as wikidataIds, LABELS } from './labels';
import { outPath, RELEASE } from './overture';

interface Poi { id: string; class: string; name: string | null; name_en?: string | null; tags: { key: string; value: string }[]; rid: string; updated: string; dataset: string; lat: number; lon: number }
interface Place { id: string; name: string | null; name_en?: string | null; brand_wikidata?: string | null; basic_category: string | null; primary_category: string | null; hierarchy: string[] | null; confidence: number; website: string | null; brand: string | null; sources: { dataset: string; record_id: string | null; update_time: string | null }[]; lat: number; lon: number }
interface Extract { iata: string; release: string; extracted: string; error?: string; aerodrome: { name: string; rid: string; updated: string; bbox: [number, number, number, number] }; terminals: { name: string; name_en?: string | null; subtype: string | null; class: string | null; m2: number; wkt: string }[]; pois: Poi[]; places: Place[] }

const VERIFIER = { kind: 'agent' as const, name: 'overture-extract', run: `overture-${RELEASE}` };

/** "Changi Airport Terminal 3" → "T3", "Terminal A" → "Terminal A", "International Terminal" → "International".
    Halls and satellites fold into their terminal ("Terminal 2E", "T5B" → "T2", "T5"): coarser, never wrong.
    Japanese, Chinese and Korean names count too: "第2ターミナル", "1号航站楼", "第一航廈", "제1여객터미널" → "T2", "T1", "T1", "T1". */
export function terminalLabel(raw: string | null): string | null {
  if (!raw) return null;
  const name = raw.normalize('NFKC').replace(/[一二三四五]/g, (d) => String('一二三四五'.indexOf(d) + 1));
  let m = /\bterminal\s*([0-9]{1,2})[A-Z]?\b/i.exec(name) ?? /\bT([0-9]{1,2})[A-Z]?\b/.exec(name)
    ?? /([0-9]{1,2})\s*[号號]?\s*(?:旅客)?(?:ターミナル|航站楼|航廈|航厦)/.exec(name) ?? /제\s*([0-9]{1,2})\s*(?:여객)?\s*터미널/.exec(name);
  if (m) return `T${Number(m[1])}`;
  if (/国際線|国际|國際/.test(name) && /ターミナル|航站楼|航廈|航厦/.test(name)) return 'International';
  if (/国内線|国内|國內/.test(name) && /ターミナル|航站楼|航廈|航厦/.test(name)) return 'Domestic';
  m = /\bterminal\s+([A-Z])\b/i.exec(name);
  if (m) return `Terminal ${m[1]!.toUpperCase()}`;
  m = /\b(international|domestic|north|south|east|west|main|central)\s+terminal\b/i.exec(name);
  return m ? m[1]![0]!.toUpperCase() + m[1]!.slice(1).toLowerCase() : null;
}

/** OSM level:ref "0", "-1", "1;2" → "L0", "L-1", "L1". Anything else is not a level we can name.
    Only level:ref is read: OSM's plain level is a floor index, and Changi's "Level 1" arrival hall is level=0 there. */
export function levelLabel(v: string | undefined): string | null {
  const m = v ? /^(-?\d{1,2})(?:;|$)/.exec(v.trim()) : null;
  return m ? `L${Number(m[1])}` : null;
}

/** Gate refs into the ranges _meta.json holds: A1, A2 … A21 → "A1-A21". A gap of more than 20 starts a new range. */
export function gateRanges(refs: string[]): string[] {
  const by = new Map<string, number[]>();
  for (const r of refs) {
    const m = /^(?:gate\s*)?([A-Z]?)(\d{1,3})[A-Z]?$/i.exec(r.trim());
    if (m) by.set(m[1]!.toUpperCase(), [...(by.get(m[1]!.toUpperCase()) ?? []), Number(m[2])]);
  }
  const out: string[] = [];
  for (const [letter, nums] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    let start = sorted[0]!, prev = start;
    for (const n of [...sorted.slice(1), Infinity]) {
      if (n - prev > 20) { out.push(`${letter}${start}-${letter}${prev}`); start = n; }
      prev = n;
    }
  }
  return out;
}

const OSM_CATEGORY: Record<string, Category> = {
  toilets: 'toilet', atm: 'atm', drinking_water: 'water', railway_station: 'metro', subway_station: 'metro', light_rail_station: 'metro',
  monorail_station: 'metro', tram_stop: 'metro', bus_station: 'bus', taxi: 'taxi', bureau_de_change: 'currency_exchange', pharmacy: 'pharmacy',
  place_of_worship: 'prayer_room', shower: 'shower', luggage_locker: 'luggage_storage',
};
/** Trains that only run between terminals are not a way into town. */
const PEOPLE_MOVER = /skytrain|skylink|sky ?line|plane train|people ?mover|inter-?terminal|terminal link|aerotrain|airside|automated|cdgval|\bATS\b|\bLISA\b|employees?\b|staff only|crew|旅客捷运|旅客捷運|国际机场捷运|國際機場捷運/i;
const DRINKS_ONLY = /(^|_)(bar|pub|brewery|winery|nightclub|lounge|liquor|beer|wine|cocktail|hookah|distillery|night_club)(_|$)/;

export function placeCategory(p: Place): Category | null {
  const c = p.primary_category ?? '', h = p.hierarchy ?? [];
  if (c === 'airport_lounge') return 'lounge';
  if (c === 'pharmacy' || c === 'drugstore') return 'pharmacy';
  if (c === 'currency_exchange') return 'currency_exchange';
  if (c === 'atm') return 'atm';
  if (c === 'mobile_phone_store' || c === 'telecommunications_company' || c === 'telecommunications') return 'sim_kiosk';
  if (c === 'luggage_storage' || c === 'luggage_storage_facility') return 'luggage_storage';
  if (h.includes('religious_organization') || /mosque|chapel|church|place_of_worship|prayer|synagogue|temple|interfaith/.test(c)) return 'prayer_room';
  if (h[0] === 'food_and_drink' && !DRINKS_ONLY.test(c)) return 'restaurant';
  return null;
}

/** Rings of a POLYGON or MULTIPOLYGON in WKT, as [lon, lat] pairs. */
export function rings(wkt: string): [number, number][][] {
  return [...wkt.matchAll(/\(([^()]+)\)/g)].map((m) => m[1]!.split(',').map((p) => p.trim().split(/\s+/).map(Number) as [number, number]));
}
/** Even-odd rule across all rings, so holes count as outside. */
export function inside(pt: { lat: number; lon: number }, rs: [number, number][][]): boolean {
  let odd = false;
  for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if ((yi > pt.lat) !== (yj > pt.lat) && pt.lon < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}
/** Buildings that carry a terminal's name but are not where travellers walk: car parks, roofs over pick-up points, taxi queues, hotels. */
const NOT_TERMINAL_CLASS = new Set(['parking', 'roof', 'fire_station', 'hangar', 'warehouse', 'hotel', 'garage', 'garages', 'carport', 'shed', 'office']);
const NOT_TERMINAL_NAME = /car ?park|parking|garage|pick-?up|drop-?off|taxi|queue|hotel|\binn\b|fire station|cargo|kargo|freight|hangar|substation|office|crew|staff|ekip|personnel|general aviation|business aviation|\bFBO\b|\bVIP\b|executive|駐車場|停车场|停車場|주차장|貨物|货运|貨運|화물|ホテル|酒店|호텔/i;
/** Terminal, concourse, pier and satellite buildings, smallest first so a pier wins over the terminal around it.
    Tiny or broken footprints are left out. A concourse has no terminal label but still counts as inside. */
export function terminalShapes(ts: Extract['terminals']) {
  return ts.filter((t) => Number(t.m2) >= 2000 && !NOT_TERMINAL_CLASS.has(t.class ?? '') && ![t.name, t.name_en].some((n) => n && NOT_TERMINAL_NAME.test(n)))
    .map((t) => ({ name: t.name_en || t.name, label: terminalLabel(t.name_en || t.name) ?? terminalLabel(t.name), m2: Number(t.m2), rings: rings(t.wkt) }))
    .sort((a, b) => a.m2 - b.m2);
}
/** A place this close to a gate is in a pier or concourse, even where the building itself is not mapped. Where no terminal is
    mapped at all, the halls can sit a kilometre from the gates (Istanbul), so the reach widens; car hire and airport hotels lie further out. */
const GATE_REACH_M = 120;
const GATE_REACH_UNMAPPED_M = 1000;
const NOT_OPEN = /opening date|opens? in|under construction|proposed|planned|not yet open/i;
const LETTER_STOP = /^[A-Z](?: (?:North|South|East|West))?$/;
/** People-mover stops by name: "Gates A1-A23", "Station B", "A8-A21", "T4S". */
const GATE_STOP = /(\bgates?\b|^station [A-Z0-9]$|^[A-Z]?\d+\s*[-–]\s*[A-Z]?\d+$|^T\d+[A-Z]?$)/i;
/** A station or stop this far from every terminal and gate is not how anyone leaves the airport (Changi Business Park, O'Hare's car hire hub). */
const TRANSIT_REACH_M = 1500;
/** A rail network or operator named after an airport, and not after a railway, is the airport's own shuttle:
    "Heathrow Airport", "인천공항시설관리". "공항철도" (Airport Railroad), "Airport Express" and "Tokyo Monorail" are ways into town. */
const AIRPORT_WORD = /airport|aeropuerto|a[ée]roport|aeroporto|flughafen|luchthaven|havaliman|lotnisko|空港|机场|機場|공항|sân bay|สนามบิน|ท่าอากาศยาน|bandara|مطار|аэропорт|fraport|\baena\b|\bADP\b|swedavia|avinor|finavia|\bdaa\b/i;
/** Bus stops that are car parks, depots or staff shuttles. */
const INTERNAL_BUS = /\bparking\b|busparking|depot|场站|車庫|employees?|staff|crew/i;
const RAIL_WORD = /rail|metro|subway|underground|express|\bline\b|train|bahn|tren|treno|cercan|\bRER\b|철도|鉄道|铁路|鐵路|地铁|地鐵|捷運|捷运|電鉄|电铁/i;
/** With no network or operator either, a stop named like a terminal, concourse or car park is a shuttle too (CDG, Dubai, Pudong, Denver).
    "Schiphol Airport", tagged with neither, is a main-line station and stays. */
const INTERNAL_STOP = /\b(terminal|concourse|gates?|satellite|pier|parking|parc)\b|^[A-Z]?\d*[A-Z]?$|^P\d+$|ターミナル|航站楼|터미널|탑승동|อาคารผู้โดยสาร|مبنى|كونكورس/i;

/** Why a station or stop is not a way out of the airport: a people mover, a staff shuttle, a car-park stop, or not open yet. Null when it is. */
export function notAWayOut(cat: Category, name: string | null, t: Record<string, string>): string | null {
  if (cat !== 'metro' && cat !== 'bus' && cat !== 'taxi') return null;
  if ([name, t.network, t.operator].some((v) => v && PEOPLE_MOVER.test(v))) return 'people mover';
  if ((cat === 'metro' || cat === 'bus') && [t.note, t.description].some((v) => v && NOT_OPEN.test(v))) return 'not open yet';
  if (cat === 'bus') return name && INTERNAL_BUS.test(name) ? 'car park, depot or staff stop' : null;
  if (cat !== 'metro') return null;
  if (!name) return 'unnamed station';
  if (GATE_STOP.test(name) || (t.station === 'monorail' && LETTER_STOP.test(name))) return 'gate stop';
  const owner = t.network ?? t.operator;
  // Untagged stops named after the airport ("首都机场3号航站楼", "Capital Airport Terminal 3") are city rail; "Terminal 2 Gare" is the shuttle.
  if (owner ? AIRPORT_WORD.test(owner) && !RAIL_WORD.test(owner) : INTERNAL_STOP.test(name) && !AIRPORT_WORD.test(name)) return 'run by the airport';
  return null;
}

const tagsOf = (p: Poi) => Object.fromEntries(p.tags.map((t) => [t.key, t.value]));
const osmUrl = (rid: string) => { const m = /^([nwr])(\d+)/.exec(rid); return m ? `https://www.openstreetmap.org/${({ n: 'node', w: 'way', r: 'relation' } as const)[m[1] as 'n' | 'w' | 'r']}/${m[2]}` : null; };
const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);
/** OSM tags in which a mapper records the day they confirmed a place on the ground. */
export const SURVEY_TAGS = ['check_date', 'survey:date', 'survey_date'] as const;
/**
 * A mapper's survey date ("check_date=2025-06-14", "survey:date=2024-03") as YYYY-MM-DD, or null.
 * A bare month counts as its first day, so it never looks newer than it is. A future or malformed date counts as nothing.
 */
export function surveyDay(v: string | null | undefined, today: string): string | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec((v ?? '').trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || (m[3] !== undefined && (Number(m[3]) < 1 || Number(m[3]) > 31))) return null;
  const d = `${m[1]}-${m[2]}-${m[3] ?? '01'}`;
  return d >= '2004-08-01' && d <= today ? d : null; // OSM began in August 2004
}
/** The latest of some YYYY-MM-DD dates. */
export const newest = (...dates: (string | null)[]) => dates.filter((d): d is string => !!d).sort().at(-1) ?? null;
const cut = (raw: string, n = 80) => { const s = stripHidden(raw).trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
const words = (c: string) => c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
const DEFAULT_NAME: Record<Category, string> = {
  toilet: 'Toilets', atm: 'ATM', water: 'Drinking water', metro: 'Station', bus: 'Bus station', taxi: 'Taxi rank', currency_exchange: 'Currency exchange',
  pharmacy: 'Pharmacy', prayer_room: 'Prayer room', shower: 'Showers', luggage_storage: 'Luggage lockers', lounge: 'Lounge', restaurant: 'Restaurant',
  sim_kiosk: 'SIM desk', wifi_network: 'Wi-Fi', charging: 'Charging point', rest_zone: 'Rest area',
};

/** Letters outside the Latin script: 江北机场, Аэропорт, ท่าอากาศยาน. Someone who reads English cannot read them. */
export const foreignScript = (s: string | null | undefined) => !!s && /(?=\p{L})\P{Script=Latin}/u.test(s);

const FOREIGN = String.raw`(?:(?=[\p{L}\p{M}])[^\p{Script=Latin}\p{Script=Inherited}\p{Script=Common}]|[　-〿・ー])`;
const FOREIGN_LETTER = /(?=\p{L})[^\p{Script=Latin}\p{Script=Inherited}\p{Script=Common}]/gu;
const FOREIGN_RUN = new RegExp(String.raw`(?:(?<![\p{L}\p{Nd}])\p{Nd}+)?${FOREIGN}(?:${FOREIGN}|\p{Nd})*`, 'gu');
/** The part of a mixed name already written in Latin letters: "Hui Lau Shan (许留山)" → "Hui Lau Shan", "KFC 肯德基" → "KFC". */
export function latinPart(s: string | null): string | null {
  if (!s) return null;
  const text = s.normalize('NFKC');
  // Only when the Latin part is a real share of the name: "Jalファーストクラスラウンジ" is a Japanese name, not "Jal".
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const other = text.match(FOREIGN_LETTER)?.length ?? 0;
  if (latin < 3 || latin * 2 < other) return null;
  // Letters and marks of other scripts go (Thai vowel signs are marks, not letters), with CJK punctuation, ー and ・,
  // and the digits that belonged to them ("羽田空港第2ターミナル店"). "T1" in "浦东机场T1国际" keeps its digit.
  let out = text.replace(FOREIGN_RUN, ' ').replace(/\(\s*\)|\[\s*\]/g, ' ');
  if ((out.match(/\(/g)?.length ?? 0) !== (out.match(/\)/g)?.length ?? 0)) out = out.replace(/[()]/g, ' ');
  out = out.replace(/\s+/g, ' ').replace(/^[\s\-–—·|/,:@&]+|[\s\-–—·|/,:@&]+$/g, '').trim().replace(/^\(([^()]*)\)$/, '$1').trim();
  return (out.match(/\p{Script=Latin}/gu)?.length ?? 0) >= 3 ? out : null;
}

/**
 * What the app calls a place. An English name from a source comes first. A local name in Latin letters ("Aeropuerto T4")
 * stays, since it is readable and matches the sign. Otherwise the place is described ("Station, Chongqing Rail Transit").
 * The local name is kept in `local` whenever it differs: it is what the sign says, and what to show someone.
 * Nothing is translated here: every English word comes from OSM, Overture, Wikidata or the category.
 */
export function displayName(local: string | null | undefined, english: (string | null | undefined)[], instead: (string | null | undefined)[]): { value: string; local?: string } {
  const clean = (s: string | null | undefined) => (s ? stripHidden(s).replace(/\s+/g, ' ').trim() : '');
  const pick = (xs: (string | null | undefined)[]) => xs.map(clean).find((s) => s && !foreignScript(s)) || null;
  const here = clean(local) || null;
  const value = pick(english) ?? (here && !foreignScript(here) ? here : latinPart(here) ?? pick(instead)) ?? 'Place';
  return here && here !== value ? { value, local: here } : { value };
}

let labels: Record<string, string> | null = null;
/** The English Wikidata label for an OSM *:wikidata tag or an Overture brand id, from npm run extract:labels. */
const loadLabels = () => (labels ??= existsSync(LABELS) ? (JSON.parse(readFileSync(LABELS, 'utf8')) as Record<string, string>) : {});
const wikidataLabel = (v: string | null | undefined) => wikidataIds(v).map((q) => loadLabels()[q]).find(Boolean) ?? null;
/** The English name of a network, operator or brand, and the Wikidata item it came from when it did not come from OSM itself. */
function englishOf(t: Record<string, string>, k: 'network' | 'operator' | 'brand'): { value: string; q?: string; matched?: string } | null {
  if (t[`${k}:en`]) return { value: t[`${k}:en`]! };
  const L = loadLabels();
  const q = wikidataIds(t[`${k}:wikidata`]).find((id) => L[id]);
  if (q) return { value: L[q]!, q };
  // No id, but one Wikidata item carries exactly the tagged name as its label ("東京モノレール" → Tokyo Monorail).
  const raw = (t[k] ?? '').split(/[;,、]/).map((s) => s.trim()).find((s) => L[`name:${s}`] && L[L[`name:${s}`]!]);
  return raw ? { value: L[L[`name:${raw}`]!]!, q: L[`name:${raw}`]!, matched: raw } : null;
}
const wikidataEvidence = (q: string, en: string, matched: string | undefined, fallback: string): Evidence => ({
  url: `https://www.wikidata.org/wiki/${q}`, archived_url: null, archive_status: 'not_archived', retrieved_at: loadLabels()._retrieved ?? fallback,
  quote: en, quote_lang: 'en', snippet: `${q}; label (en): ${en}${matched ? `; label: ${matched}` : ''}`, method: 'wikidata', verifier: VERIFIER,
});
/** Distance in metres, good enough inside an airport. */
const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const k = 111_320, x = (a.lon - b.lon) * k * Math.cos((a.lat * Math.PI) / 180), y = (a.lat - b.lat) * k;
  return Math.hypot(x, y);
};
const claim = (value: Claim['value'], date: string | null): Claim => (date
  ? { value, rank: 'preferred', status: 'verified', check_date: date, evidence: ['ev1'] }
  : { value, rank: 'preferred', status: 'unverified', check_date: null, evidence: ['ev1'] });

export function buildAirport(a: Tier1Airport, x: Extract, langCode: string, tier1: Tier1Airport[]) {
  const gates = x.pois.filter((p) => p.class === 'airport_gate');
  const gateRefs = gates.map((g) => { const t = tagsOf(g); return t.ref ?? g.name ?? ''; }).filter(Boolean);
  const gatePoints = gates.map((g) => ({ ...g, label: (tagsOf(g).ref ?? g.name ?? '').replace(/^gate\s*/i, '') })).filter((g) => /^[A-Z]?\d{1,3}[A-Z]?$/i.test(g.label));
  const closestGate = (p: { lat: number; lon: number }) => {
    let best: { label: string; d: number } | null = null;
    for (const g of gatePoints) { const d = metres(p, g); if (!best || d < best.d) best = { label: g.label.toUpperCase(), d }; }
    return best;
  };
  const named = (s: string | null) => (s ? s : null);
  const lang = (s: string) => (/[^\u0000-ɏ -⁯]/.test(s) ? langCode : 'en');
  const recs: AirportRecord[] = [];
  const shapes = terminalShapes(x.terminals);
  const labelled = shapes.filter((t) => t.label);
  // With no terminal buildings and no gates there is nothing to screen against, and everything inside the airport fence stays.
  const hasTerminals = shapes.length > 0 || gatePoints.length > 0;
  const reach = labelled.length ? GATE_REACH_M : GATE_REACH_UNMAPPED_M;
  const terminalAt = (p: { lat: number; lon: number }) => labelled.find((t) => inside(p, t.rings))?.label ?? null;
  /** Inside a terminal, pier or concourse, or close enough to a gate to be in one. Car parks, hotels, offices and cargo sheds are not. */
  const inComplex = (p: { lat: number; lon: number }) => shapes.some((t) => inside(p, t.rings)) || (closestGate(p)?.d ?? Infinity) <= reach;
  /**
   * "Near gate B12" within 60 m, else the concourse or pier the point is in when that building has no terminal label.
   * A map point says nothing about the floor: a SIM desk on the arrivals concourse can sit under gate A12. Places that are
   * usually landside never get a gate.
   */
  const LANDSIDE = new Set<Category>(['metro', 'bus', 'taxi', 'sim_kiosk', 'currency_exchange', 'luggage_storage']);
  const zoneOf = (p: { lat: number; lon: number }, cat: Category) => {
    const g = LANDSIDE.has(cat) ? null : closestGate(p);
    if (g && g.d <= 60) return `Near gate ${g.label}`;
    const hall = shapes.find((t) => inside(p, t.rings));
    return hall && !hall.label ? cut(hall.name, 60) : null;
  };
  const TRANSPORT = new Set<Category>(['metro', 'bus', 'taxi']);
  const anchors = [...gatePoints, ...shapes.flatMap((t) => t.rings.flat().map(([lon, lat]) => ({ lat, lon })))];
  const reachOf = (p: { lat: number; lon: number }) => (shapes.some((t) => inside(p, t.rings)) ? 0 : Math.min(...anchors.map((q) => metres(p, q))));
  /** Already kept: same kind, same name and same local name, within 15 m (the men's and the women's "Toilets" are one stop). */
  const twin = (cat: Category, nm: { value: string; local?: string }, p: { lat: number; lon: number }) => recs.some((r) => r.category === cat
    && r.name.value === cut(nm.value) && (r.name.local ?? null) === (nm.local ? cut(nm.local) : null) && !!r.location.geo && metres(r.location.geo, p) < 15);

  for (const p of x.pois) {
    const cat = OSM_CATEGORY[p.class];
    if (!cat) continue;
    const t = tagsOf(p);
    const english = t['name:en'] ?? p.name_en ?? null;
    const name = named(english ?? p.name ?? t.name ?? null);
    if (notAWayOut(cat, name, t)) continue;
    if (TRANSPORT.has(cat) && anchors.length && reachOf(p) > TRANSIT_REACH_M) continue;
    const terminal = terminalAt(p);
    if (cat === 'prayer_room' && !terminal) continue;
    if (hasTerminals && !TRANSPORT.has(cat) && !inComplex(p)) continue; // toilets in car parks, ATMs in office blocks
    const url = osmUrl(p.rid);
    const defining = ['amenity', 'railway', 'public_transport', 'station', 'highway', 'aeroway'].find((k) => t[k]);
    if (!url || !defining) continue;
    // A fact is as fresh as the last time a mapper touched it or, when newer, the day one confirmed it on the ground.
    const today = x.extracted.slice(0, 10);
    const date = newest(day(p.updated), ...SURVEY_TAGS.map((k) => surveyDay(t[k], today)));
    const claims: Record<string, Claim> = { existence: claim(true, date) };
    if (t.opening_hours) claims.hours = claim(t.opening_hours === '24/7' ? '24 h' : cut(t.opening_hours, 120), newest(date, surveyDay(t['check_date:opening_hours'], today)));
    // A station is known by its network ("London Underground"), not by whoever owns the building ("Heathrow Airport Holdings").
    // In English when OSM or Wikidata has it ("广州地铁" → "Guangzhou Metro"), else as tagged.
    // An English name from Wikidata cites Wikidata as a second source, so the value can be traced past the OSM tag.
    const order = cat === 'metro' || cat === 'bus' ? (['network', 'operator'] as const) : (['operator', 'brand', 'network'] as const);
    const byEn = order.map((k) => englishOf(t, k)).find((v) => v && !foreignScript(v.value)) ?? null;
    const by = byEn?.value ?? order.map((k) => t[k]).find(Boolean) ?? null;
    const more: Record<string, Evidence> = {};
    if ((cat === 'atm' || cat === 'metro' || cat === 'bus' || cat === 'currency_exchange') && by) {
      claims.operator = claim(cut(by, 80), date);
      if (byEn?.q) { more.ev2 = wikidataEvidence(byEn.q, cut(byEn.value, 80), byEn.matched, x.extracted); claims.operator.evidence = ['ev1', 'ev2']; }
    }
    if (cat === 'toilet' && (t.changing_table === 'yes' || t.changing_table === 'no')) claims.baby_changing = claim(t.changing_table === 'yes', date);
    const readableBy = by && !foreignScript(by) ? by : null;
    const nm = displayName(p.name ?? t.name, [t['name:en'], p.name_en, t['official_name:en'], t.int_name], [readableBy ? `${DEFAULT_NAME[cat]}, ${readableBy}` : DEFAULT_NAME[cat]]);
    // The tag that makes it a station or a toilet goes first, so the quote is inside the snippet however long the tags run.
    // Two nodes for one place (the men's and the women's toilets, both "Toilets") show as one.
    if (twin(cat, nm, p)) continue;
    // The survey dates come next, so the date a fact carries can always be read in its snippet.
    const first = [defining, ...SURVEY_TAGS, 'check_date:opening_hours'].filter((k) => t[k]);
    const snippet = [...first.map((k) => `${k}=${t[k]}`), ...Object.entries(t).filter(([k]) => !first.includes(k)).sort(([k1], [k2]) => k1.localeCompare(k2)).map(([k, v]) => `${k}=${v}`)].join('; ');
    const ev: Evidence = { url, archived_url: null, archive_status: 'not_archived', retrieved_at: x.extracted, quote: cut(`${defining}=${t[defining]}`, 300), quote_lang: 'en', snippet: cut(snippet, 600), method: 'osm', verifier: VERIFIER };
    recs.push(record(a.iata, cat, `osm-${p.rid.split('@')[0]!.toLowerCase()}`, { value: cut(nm.value), lang: lang(nm.value), ...(nm.local ? { local: cut(nm.local) } : {}) },
      { terminal, level: levelLabel(t['level:ref']), side: null, near: null, zone_text: zoneOf(p, cat), geo: { lat: p.lat, lon: p.lon, precision_m: p.rid.startsWith('n') ? 10 : 25 } }, claims, ev, more));
  }

  const osmAtms = recs.filter((r) => r.category === 'atm');
  for (const p of x.places) {
    const cat = placeCategory(p);
    if (!cat || !p.name || p.confidence < 0.6) continue;
    // A terminal in the name ("… Changi Airport T3") beats a coordinate that landed in the next building.
    const named = terminalLabel(p.name) ?? terminalLabel(p.name_en ?? null);
    const known = named && labelled.some((t) => t.label === named) ? named : null;
    if (hasTerminals && !known && !inComplex(p)) continue; // outside the terminals: hotels, offices, staff canteens
    const terminal = known ?? terminalAt(p);
    if (cat === 'prayer_room' && !terminal) continue; // a temple in the next village is not the airport prayer room
    if (cat === 'atm' && osmAtms.some((r) => r.location.geo && metres(r.location.geo, p) < 25)) continue;
    const label = words(p.primary_category ?? cat);
    const origins = [...new Set(p.sources.map((s) => s.dataset).filter((d) => d && d !== 'Overture'))];
    if (origins.length && origins.every((d) => /foursquare/i.test(d))) continue; // Foursquare is not a source this project uses, even through Overture
    const from = origins.join(', ') || 'Overture';
    const snippet = `name: ${p.name}${p.name_en ? `; name (en): ${p.name_en}` : ''}${p.brand ? `; brand: ${p.brand}` : ''}; category: ${p.primary_category}; confidence: ${p.confidence}; sources: ${from}; id: ${p.id}`;
    const ev: Evidence = { url: `https://explore.overturemaps.org/#18/${p.lat}/${p.lon}`, archived_url: null, archive_status: 'not_archived', retrieved_at: x.extracted, quote: cut(p.name, 300), quote_lang: lang(p.name), snippet: cut(snippet, 600), method: 'overture', verifier: VERIFIER };
    // "星巴克" → "Starbucks" from the brand; a Chinese restaurant with no English name is "Chinese restaurant", with the sign text kept.
    const nm = displayName(p.name, [p.name_en], [wikidataLabel(p.brand_wikidata), p.brand, label]);
    if (twin(cat, nm, p)) continue;
    recs.push(record(a.iata, cat, `ovt-${p.id.replace(/-/g, '').slice(0, 16)}`, { value: cut(nm.value), lang: lang(nm.value), ...(nm.local ? { local: cut(nm.local) } : {}) },
      { terminal, level: null, side: null, near: null, zone_text: zoneOf(p, cat), geo: { lat: p.lat, lon: p.lon, precision_m: 50 } },
      { existence: claim(true, null), summary: claim(cut(label, 60), null) }, ev));
  }

  // Terminals that hold at least one place or gate; a planned terminal with nothing in it is left out.
  const used = new Set([...recs.map((r) => r.location.terminal), ...gates.map((g) => terminalAt(g))].filter((t): t is string => !!t));
  const terminals = [...used].sort((p, q) => p.localeCompare(q, 'en', { numeric: true }));
  const levels = [...new Set(recs.map((r) => r.location.level).filter((l): l is string => !!l))].sort((p, q) => Number(p.slice(1)) - Number(q.slice(1)));
  const pts = recs.map((r) => r.location.geo!).filter(Boolean);
  const [w, s, e, n] = x.aerodrome.bbox;
  const fl = (v: number) => Math.floor(v * 1e4) / 1e4, ce = (v: number) => Math.ceil(v * 1e4) / 1e4;
  const bbox: [number, number, number, number] = [fl(Math.min(w, ...pts.map((p) => p.lon))), fl(Math.min(s, ...pts.map((p) => p.lat))), ce(Math.max(e, ...pts.map((p) => p.lon))), ce(Math.max(n, ...pts.map((p) => p.lat)))];
  const short = shortName(a.name);
  const meta: AirportMeta = {
    iata: a.iata, name: a.name, short_name: short, city: a.city, country: a.country, tz: a.tz,
    terminals: terminals.length ? terminals : ['Main'], levels, gates: gateRanges(gateRefs), bbox,
    same_city: tier1.filter((o) => o.iata !== a.iata && metres(o, a) < 80_000).map((o) => ({ iata: o.iata, name: shortName(o.name) })),
  };
  return { meta, records: recs };
}

export function shortName(name: string): string {
  return name.replace(/\s+(International|Intercontinental|Regional)?\s*Airport$/i, '').replace(/\s+Airport\b/i, '').replace(/\s+International$/i, '').trim();
}

function record(iata: string, category: Category, slug: string, name: AirportRecord['name'], location: AirportRecord['location'], claims: Record<string, Claim>, ev: Evidence, more: Record<string, Evidence> = {}): AirportRecord {
  return { id: `${iata}:${category}:${slug}`, airport: iata, category, lifecycle: 'active', name, location, claims, evidence: { ev1: ev, ...more } };
}

/** Writes meta and records. Existing ids, terminals, levels, gates, arrival cards and night plans are kept. */
export function write(meta: AirportMeta, records: AirportRecord[]): { added: number; kept: number } {
  const dir = `${DATA}/airports/${meta.iata}`;
  mkdirSync(resolve(ROOT, dir), { recursive: true });
  const old = exists(`${dir}/_meta.json`) ? json<AirportMeta>(`${dir}/_meta.json`) : null;
  const union = (p: string[] = [], q: string[] = []) => [...new Set([...p, ...q])];
  const merged: AirportMeta = old ? {
    ...meta, ...Object.fromEntries((['arrival_card', 'night_plan', 'nearest'] as const).filter((k) => old[k]).map((k) => [k, old[k]])),
    terminals: union(old.terminals.filter((t) => t !== 'Main' || !meta.terminals.some((x) => x !== 'Main')), meta.terminals),
    levels: union(old.levels, meta.levels).sort((p, q) => Number(p.slice(1)) - Number(q.slice(1))),
    gates: union(old.gates, meta.gates), bbox: [Math.min(old.bbox[0], meta.bbox[0]), Math.min(old.bbox[1], meta.bbox[1]), Math.max(old.bbox[2], meta.bbox[2]), Math.max(old.bbox[3], meta.bbox[3])],
  } : meta;
  writeFileSync(resolve(ROOT, `${dir}/_meta.json`), format(merged));
  let added = 0, kept = 0;
  const by = new Map<Category, AirportRecord[]>();
  for (const c of CATEGORIES) by.set(c, []); // every category has a file, empty or not
  for (const r of records) by.get(r.category)!.push(r);
  for (const [cat, list] of by) {
    const file = `${dir}/${cat}.json`;
    const cur = exists(file) ? json<Record<string, AirportRecord>>(file) : {};
    for (const r of list) { if (cur[r.id]) kept++; else { cur[r.id] = r; added++; } }
    writeFileSync(resolve(ROOT, file), format(Object.fromEntries(Object.keys(cur).sort().map((k) => [k, cur[k]!]))));
  }
  return { added, kept };
}

if (import.meta.main) {
  const only = process.argv.slice(2).filter((x) => /^[A-Z]{3}$/.test(x));
  const tier1 = json<{ airports: Tier1Airport[] }>('data/tier1.json').airports;
  const langs = existsSync(resolve(ROOT, '.cache/wikidata/countries.json')) ? null : null; void langs;
  const countryLang = (iso: string) => (exists(`${DATA}/country/${iso}.json`) ? json<{ language: { code: string } }>(`${DATA}/country/${iso}.json`).language.code : 'und');
  const missing: string[] = [];
  let total = 0;
  for (const a of tier1.filter((t) => !only.length || only.includes(t.iata))) {
    if (!existsSync(outPath(a.iata))) { missing.push(a.iata); continue; }
    const x = JSON.parse(readFileSync(outPath(a.iata), 'utf8')) as Extract;
    if (x.error) { missing.push(`${a.iata} (${x.error})`); continue; }
    const { meta, records } = buildAirport(a, x, countryLang(a.country), tier1);
    const r = write(meta, records);
    total += records.length;
    const per: Record<string, number> = {};
    for (const rec of records) per[rec.category] = (per[rec.category] ?? 0) + 1;
    console.log(`${a.iata}: ${r.added} added, ${r.kept} kept · ${meta.terminals.join(' ')} · ${meta.gates.length} gate ranges · ${Object.entries(per).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
  console.log(`${total} records built; not built: ${missing.join(', ') || 'none'}`);
}
