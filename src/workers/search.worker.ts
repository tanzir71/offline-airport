/// <reference lib="webworker" />
import MiniSearch from 'minisearch';
import { db } from '../lib/db';
import { CATEGORY, signText, valueText } from '../lib/labels';
import { mergeAirport, type MergedRecord } from '../lib/overlay';

interface Doc { id: string; name: string; category: string; words: string; place: string; text: string }
let index: MiniSearch<Doc> | null = null;
let building: Promise<void> | null = null;

async function build(): Promise<void> {
  const d = await db();
  const base = Object.fromEntries((await d.getAll('records')).map((r) => [r.id, r]));
  const merged = mergeAirport(base, await d.getAll('overlay'));
  const next = new MiniSearch<Doc>({
    fields: ['name', 'category', 'words', 'place', 'text'],
    storeFields: [],
    searchOptions: { prefix: true, fuzzy: (t) => (t.length > 4 ? 0.2 : false), boost: { name: 3, category: 4, words: 2 }, combineWith: 'AND' },
    processTerm: (t) => t.toLocaleLowerCase('en').normalize('NFD').replace(/\p{M}/gu, ''),
  });
  next.addAll(Object.values(merged).filter((r) => r.lifecycle !== 'closed').map(doc));
  index = next;
}
function doc(r: MergedRecord): Doc {
  const c = CATEGORY[r.category];
  const text = Object.entries(r.claims).filter(([f, x]) => f !== 'password' && f !== 'existence' && x.value !== null).map(([f, x]) => valueText(f, x.value)).join(' ');
  const baby = r.claims.baby_changing?.value === true ? ' baby changing' : '';
  return { id: r.id, name: `${r.name.value} ${r.name.local ?? ''}`, category: `${c.one} ${c.short}`, words: c.words + baby, place: signText(r), text };
}

self.onmessage = async (e: MessageEvent<{ type: 'refresh' } | { type: 'query'; n: number; q: string; airport: string | null }>) => {
  const m = e.data;
  if (m.type === 'refresh') { building = build(); await building; return; }
  building ??= build();
  await building;
  const hits = index!.search(m.q).filter((h) => !m.airport || String(h.id).startsWith(`${m.airport}:`)).slice(0, 60).map((h) => String(h.id));
  self.postMessage({ n: m.n, ids: hits });
};
