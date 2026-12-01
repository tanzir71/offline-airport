/* Fills the {{slots}} of index.html from the data at build time, so every number on the landing page is the real one. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import qrcode from 'qrcode-generator';
import { freshness, freshShare, ttlFor } from '../src/lib/freshness';
import { CATEGORY, METHOD } from '../src/lib/labels';
import type { AirportRecord, Category, TtlTable } from '../src/lib/types';
import { airports, countries, json, metaOf, recordsOf, ROOT } from './data';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function icon(name: string, size: number): string {
  const svg = readFileSync(resolve(ROOT, `node_modules/@phosphor-icons/core/assets/regular/${name}.svg`), 'utf8');
  const d = [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join('');
  if (!d) throw new Error(`no path in ${name}`);
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
}

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
/** The same reel as the app's board, with glyphs fixed per build: final glyph first, then three to roll through. */
function flaps(text: string, tone: string): string {
  const cells = [...text].map((c, i) => {
    const h = createHash('sha256').update(`${text}${i}`).digest();
    return `<span class="flap"><span class="reel">${[c, ...[0, 1, 2].map((k) => GLYPHS[h[k]! % GLYPHS.length]!)].map((g) => `<span>${g}</span>`).join('')}</span></span>`;
  });
  return `<span class="flaps" data-tone="${tone}">${cells.join('')}</span>`;
}

function qr(text: string, label: string): string {
  qrcode.stringToBytes = (s: string) => [...new TextEncoder().encode(s)];
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" width="150" height="150" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
}

const span = (days: number) => (days < 365 ? `${days} d` : `${Math.round((days / 365) * 2) / 2} y`);

type Status = 'stale' | 'aging' | 'disputed' | 'verified';
const TONE: Record<Status, string> = { stale: 'red', aging: 'amber', disputed: 'violet', verified: 'green' };

/** One row per pack: share of dated facts inside their time-to-live, and the next one due. Worst first. */
export function boardRows(ttl: TtlTable, now: Date) {
  return airports().map((iata) => {
    const records = Object.values(recordsOf(iata));
    const { pct, status } = freshShare(records, ttl, now);
    let checked = '', due = '', overdue = 0, disputed = 0;
    for (const r of records) for (const [field, c] of Object.entries(r.claims)) {
      const days = ttlFor(ttl, r.category, field);
      const f = freshness(c, days, now);
      if (!f) continue;
      if (f.status === 'disputed') disputed++;
      if (f.status === 'stale') overdue++;
      if (!c.check_date) continue;
      if (c.check_date > checked) checked = c.check_date;
      const at = iso(new Date(Date.parse(c.check_date) + days * 86_400_000));
      if (f.status !== 'stale' && at >= iso(now) && (!due || at < due)) due = at;
    }
    const word: Status = disputed && status === 'verified' ? 'disputed' : (status as Status);
    return { iata, name: metaOf(iata).short_name, checked, pct, status: word, next: overdue ? `${overdue} DUE NOW` : due ? day(due).toUpperCase() : 'NONE' };
  }).sort((a, b) => a.pct - b.pct);
}

function board(ttl: TtlTable, now: Date): string {
  return boardRows(ttl, now).map((r) => {
    const on = Math.round(r.pct / 10);
    const bars = Array.from({ length: 10 }, (_, i) => `<i${i < on ? '' : ' data-off'}></i>`).join('');
    return `<tr data-tone="${TONE[r.status]}"><th scope="row">${r.iata}</th><td class="name">${esc(r.name)}</td><td class="chk">${day(r.checked).toUpperCase().padStart(6, '0')}</td><td class="bar"><span class="bars" aria-hidden="true">${bars}</span><span class="pct">${r.pct}%</span></td><td class="st">${r.status.toUpperCase()}</td><td class="nx">${r.next}</td></tr>`;
  }).join('\n');
}

const PLURAL: Record<Category, string> = {
  atm: 'ATMs', currency_exchange: 'Currency exchange', sim_kiosk: 'SIM desks', toilet: 'Toilets', water: 'Drinking water', prayer_room: 'Prayer rooms',
  restaurant: 'Food and cafés', wifi_network: 'Wi-Fi', taxi: 'Taxi ranks', metro: 'Rail and metro', bus: 'Buses', pharmacy: 'Pharmacy',
  luggage_storage: 'Left luggage', lounge: 'Lounges', shower: 'Showers', charging: 'Charging', rest_zone: 'Rest zones',
};
const SHORT_METHOD: Record<string, string> = { ...METHOD, osm: 'OSM', official_site: 'official', official_app: 'official', airline_or_operator: 'operator', on_site_observation: 'on site', user_report: 'traveller', third_party_review: 'traveller', forum_or_social: 'forum' };

/** Category, where the sample evidence comes from, and what share of its dated facts is fresh. */
function categories(all: AirportRecord[], ttl: TtlTable, now: Date): { html: string; count: number } {
  const row = (label: string, ic: string, records: AirportRecord[], fields?: string[]) => {
    const methods = new Map<string, number>();
    let ok = 0, n = 0;
    for (const r of records) for (const [field, c] of Object.entries(r.claims)) {
      if (fields && !fields.includes(field)) continue;
      for (const id of c.evidence ?? []) {
        const m = r.evidence[id]?.method;
        if (m) methods.set(SHORT_METHOD[m]!, (methods.get(SHORT_METHOD[m]!) ?? 0) + 1);
      }
      const f = freshness(c, ttlFor(ttl, r.category, field), now);
      if (f) { n++; if (f.status === 'verified') ok++; }
    }
    const top = [...methods].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k).join(', ');
    const on = n ? Math.max(1, Math.round((ok / n) * 4)) : 0;
    const pct = n ? Math.round((ok / n) * 100) : 0;
    return `<li>${icon(ic, 18)}<span class="cat"><b>${label}</b><span>${esc(top.charAt(0).toUpperCase() + top.slice(1))}</span></span><span class="cover" role="img" aria-label="${pct}% of facts fresh">${[0, 1, 2, 3].map((i) => `<i${i < on ? '' : ' data-off'}></i>`).join('')}</span></li>`;
  };
  const order: Category[] = ['atm', 'currency_exchange', 'sim_kiosk', 'toilet', 'water', 'prayer_room', 'restaurant', 'wifi_network', 'taxi', 'metro', 'bus', 'pharmacy', 'luggage_storage', 'lounge', 'shower', 'charging', 'rest_zone'];
  const rows = order.map((c) => row(PLURAL[c], CATEGORY[c].icon, all.filter((r) => r.category === c)));
  rows.splice(4, 0, row('Baby care', 'baby', all.filter((r) => r.category === 'toilet'), ['baby_changing']));
  return { html: rows.join('\n'), count: rows.length };
}

/** "IST · official site · sample · checked 1 Dec" */
function source(record: string, field: string): string {
  const iata = record.slice(0, 3);
  const r = recordsOf(iata)[record];
  const c = r?.claims[field];
  if (!r || !c?.check_date) throw new Error(`landing: ${record}.${field} is gone`);
  const m = r.evidence[c.evidence?.[0] ?? '']?.method;
  return `${iata} · ${m ? METHOD[m] : 'Sample'} · sample · checked ${day(c.check_date)}`;
}

export function fillLanding(html: string, opts: { repo: string | null; now?: Date }): string {
  const now = opts.now ?? new Date();
  const index = json<{ airports: { bytes: number }[] }>('public/data/index.json');
  const ttl = json<{ ttl: TtlTable }>('data/ttl.json').ttl;
  const all = airports().flatMap((a) => Object.values(recordsOf(a)));
  const kb = index.airports.map((a) => Math.round(a.bytes / 1024)).sort((a, b) => a - b);
  const cats = categories(all, ttl, now);
  const facts = all.reduce((n, r) => n + Object.keys(r.claims).length, 0);
  const repoUrl = opts.repo ? `https://github.com/${opts.repo}` : null;
  const [owner, name] = (opts.repo ?? 'OWNER/offline-airport').split('/');
  const slots: Record<string, string> = {
    build: iso(now).replace(/-/g, '.'),
    asof: `${day(iso(now))} ${now.getUTCFullYear()}`.toUpperCase(),
    airports: String(airports().length),
    countries: String(countries().length),
    facts: facts.toLocaleString('en'),
    kb: `${kb[0]}–${kb.at(-1)} KB`,
    kbmax: `${kb.at(-1)} KB`,
    board: board(ttl, now),
    cats: cats.html,
    ncats: String(cats.count),
    'src.connect': source('IST:wifi_network:iga-wifi', 'auth_type'),
    'src.pay': source('IST:atm:arrivals-exits', 'existence'),
    'src.ride': source('IST:metro:m11', 'last_departure'),
    'ttl.password': span(ttlFor(ttl, 'wifi_network', 'password')),
    'ttl.price': span(ttlFor(ttl, 'taxi', 'fare')),
    'ttl.shop': span(ttlFor(ttl, 'restaurant', 'existence')),
    'ttl.atm': span(ttlFor(ttl, 'atm', 'existence')),
    'ttl.fixed': span(ttlFor(ttl, 'toilet', 'existence')),
    qr: qr('WIFI:T:nopass;S:Kahve Durağı Guest;;', 'Sample QR code for a network called Kahve Durağı Guest'),
    backup: `offline-airport-${iso(now)}.json`,
    fork: `gh repo fork ${owner}/${name} --clone`,
    today: iso(now),
  };
  return html
    // <a data-repo="path">: a link into the public repository, or plain text when the build does not know one.
    .replace(/<a data-repo="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (_, path: string, attrs: string, body: string) =>
      repoUrl ? `<a href="${repoUrl}${path && `/${path}`}"${attrs}>${body}</a>` : attrs.includes('class="btn') ? '' : `<span>${body}</span>`)
    .replace(/\{\{icon:([a-z-]+):(\d+)\}\}/g, (_, n: string, s: string) => icon(n, Number(s)))
    .replace(/\{\{flaps:([^:}]+(?::[^:}]+)?):(char|green)\}\}/g, (_, t: string, tone: string) => flaps(t, tone))
    .replace(/\{\{([a-z.]+)\}\}/g, (m, k: string) => {
      if (!(k in slots)) throw new Error(`landing: unknown slot ${m}`);
      return slots[k]!;
    });
}
