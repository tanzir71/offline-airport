/* M08 Find, M09 Wi-Fi, and every other place. */
import { useEffect, useState } from 'preact/hooks';
import { Freshness } from '../../components/Freshness';
import { Icon, type IconName } from '../../components/Icon';
import { Button, Chip, IconTile, LocationSign, PlaceRow } from '../../components/bits';
import { CATEGORY, fieldLabel, METHOD, signText, valueText } from '../../lib/labels';
import type { MergedRecord } from '../../lib/overlay';
import { search } from '../../lib/search';
import { airportNow } from '../../lib/time';
import type { AirportRecord, Category, Claim } from '../../lib/types';
import { dropEdit, report, toast } from '../act';
import { go } from '../router';
import { active, claimFresh, currentAirport, FILTERS, metaOf, openEvidence, passes, pill, placeFresh, rowMeta, summaryOf, type Filter } from '../select';
import { saveSettings, useNow, useStore } from '../state';
import { Box, Head, LocalName, Over, SampleNote, Screen, StatusPill, TopBar } from '../ui';

interface Tile { id: string; label: string; icon: IconName; match: (r: AirportRecord) => boolean }
const cat = (c: Category): Tile => ({ id: c, label: CATEGORY[c].short, icon: CATEGORY[c].icon, match: (r) => r.category === c });
const BABY: Tile = { id: 'baby', label: 'Baby care', icon: 'baby', match: (r) => r.category === 'toilet' && r.claims.baby_changing?.value === true };
export const MORE: Category[] = ['shower', 'charging', 'rest_zone'];
export const TILES: Tile[] = [
  cat('atm'), cat('currency_exchange'), cat('sim_kiosk'), cat('toilet'), cat('water'), cat('prayer_room'), cat('restaurant'), cat('wifi_network'),
  cat('taxi'), cat('metro'), cat('bus'), cat('pharmacy'), cat('luggage_storage'), BABY, cat('lounge'),
];
export const tileFor = (id: string): Tile | null => TILES.find((t) => t.id === id) ?? (id === 'more' ? { id, label: 'More', icon: 'plus', match: (r) => MORE.includes(r.category) } : (CATEGORY as Record<string, unknown>)[id] ? cat(id as Category) : null);

export function Find({ at, catId }: { at: string | null; catId: string | null }) {
  const s = useStore((x) => x);
  const now = useNow();
  const iata = at && s.packs[at] ? at : currentAirport(s, now);
  const [q, setQ] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  useEffect(() => { if (at && s.packs[at] && s.settings.airport !== at) void saveSettings({ airport: at }); }, [at]);
  useEffect(() => {
    let on = true;
    if (q.trim()) void search(q, iata).then((r) => { if (on) setIds(r); }); else setIds([]);
    return () => { on = false; };
  }, [q, iata, s.records]);
  const meta = metaOf(s, iata);
  if (!iata || !meta) return (
    <Screen tab="find" gap={16}>
      <StatusPill />
      <Head title="Find" text="Nothing is saved yet. Download an airport first, then search it with no signal." />
      <Button size="xl" block icon="download-simple" href="#/pick">Pick airports</Button>
    </Screen>
  );
  const minutes = airportNow(meta.tz, now).minutes;
  const shown = active(s, iata).filter((r) => passes(r, filter, minutes));
  const tile = catId ? tileFor(catId) : null;
  const saved = Object.keys(s.packs).sort();
  const list: MergedRecord[] = q.trim() ? ids.map((id) => s.records[iata]?.[id]).filter((r): r is MergedRecord => !!r && r.lifecycle === 'active' && passes(r, filter, minutes))
    : tile ? shown.filter(tile.match)
    : meta.nearest?.length ? meta.nearest.map((id) => s.records[iata]?.[id]).filter((r): r is MergedRecord => !!r && r.lifecycle === 'active' && passes(r, filter, minutes))
    : shown;
  return (
    <Screen tab="find">
      {tile && !q.trim() ? <TopBar to="/find" title={tile.label} code={iata} /> : (
        <>
          <StatusPill />
          <div class="split">
            <h1 class="t-h1">Find at {iata}</h1>
            {saved.length > 1 && <label class="link switcher">Change<select aria-label="Airport" value={iata} onChange={(e) => { const v = e.currentTarget.value; void saveSettings({ airport: v }); go(`/find?at=${v}`); }}>{saved.map((i) => <option key={i} value={i}>{i} · {s.packs[i]!.meta.name}</option>)}</select></label>}
          </div>
        </>
      )}
      <label class="search"><Icon name="magnifying-glass" size={20} /><input type="search" aria-label="Search places" placeholder="Toilets, water, prayer, ATM…" value={q} onInput={(e) => setQ(e.currentTarget.value)} /></label>
      <div class="chips" role="group" aria-label="Filter">{FILTERS.map(([f, label]) => <Chip key={f} on={f === filter} onClick={() => setFilter(f)}>{label}</Chip>)}</div>
      {!q.trim() && !tile && (
        <nav class="card cats" aria-label="Categories">
          {TILES.map((t) => { const n = shown.filter(t.match).length; return <a key={t.id} href={`#/find?cat=${t.id}`}><Icon name={t.icon} size={24} /><span class="t-label-s">{t.label}</span><span class="t-mono-s">{n}</span></a>; })}
          <a href="#/find?cat=more"><Icon name="plus" size={24} /><span class="t-label-s">More</span></a>
        </nav>
      )}
      {q.trim() ? <Over>{`${list.length} ${list.length === 1 ? 'match' : 'matches'}`}</Over> : !tile && <Over>{meta.nearest?.length ? 'Nearest to the arrivals exit' : `All places · ${list.length}`}</Over>}
      <div class="card list" data-testid="results">
        {list.map((r) => <PlaceRow key={r.id} icon={CATEGORY[r.category].icon} title={r.name.value} where={signText(r)} fresh={pill(placeFresh(r, now))} meta={rowMeta(r)} href={`#/place/${r.id}`} />)}
        {!list.length && <p class="t-body-m c2" style={{ padding: '16px' }}>{q.trim() ? `Nothing on this phone matches “${q.trim()}”.` : 'Nothing here with this filter.'}</p>}
      </div>
      <SampleNote center />
    </Screen>
  );
}

const HIDE = new Set(['summary', 'existence', 'ssid', 'description']);
/** Fields in reading order. Head facts are shown above, and not-applicable rows only when they say something. */
export function fieldRows(r: MergedRecord): [string, Claim][] {
  const order = ['hours', 'cost', 'access_methods', 'time_limit_minutes', 'password', 'fare', 'price', 'last_departure', 'first_departure'];
  return Object.entries(r.claims).filter(([f]) => !HIDE.has(f) && f !== 'auth_type').sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
}
export function disputes(r: MergedRecord): { field: string; title: string; text: string }[] {
  return Object.entries(r.claims).filter(([, c]) => c.alternates?.some((a) => a.rank !== 'deprecated')).map(([field, c]) => {
    const who = (keys: string[]) => { const e = r.evidence[keys[0] ?? '']; return e ? ({ official_site: 'The airport site', official_app: 'The airport app', airline_or_operator: 'The operator', osm: 'OpenStreetMap', overture: 'Overture Maps', wikidata: 'Wikidata', third_party_review: 'A traveller guide', on_site_observation: 'A traveller on site', user_report: 'A traveller', forum_or_social: 'A forum post' })[e.method] ?? METHOD[e.method] : 'Another source'; };
    const alt = c.alternates!.find((a) => a.rank !== 'deprecated')!;
    return { field, title: field === 'ssid' ? 'Network name disputed' : `${fieldLabel(field)} disputed`, text: `${who(c.evidence)} says “${valueText(field, c.value)}”. ${who(alt.evidence)} says “${valueText(field, alt.value)}”.${field === 'ssid' ? ' Match the sign before you join.' : ''}` };
  });
}

export function Place({ id }: { id: string }) {
  const s = useStore((x) => x);
  const now = useNow();
  const iata = id.slice(0, 3);
  const r = s.records[iata]?.[id];
  if (!r) return (
    <Screen tab="find" gap={16}><TopBar to="/find" title="Not found" code={iata} /><Head title="This place is not on this phone" text="It may belong to an airport you have not downloaded." /><Button size="xl" block href="#/find">Back to Find</Button></Screen>
  );
  const wifi = r.category === 'wifi_network';
  const main = wifi ? 'ssid' : 'existence';
  const ev = r.claims[main]?.evidence.length ?? 0;
  const alt = r.claims[main]?.alternates?.reduce((n, a) => n + a.evidence.length, 0) ?? 0;
  const password = wifi && r.claims.password?.scope === 'public_posted' && typeof r.claims.password.value === 'string' ? r.claims.password.value : null;
  const desc = r.claims.description?.value;
  return (
    <Screen tab="find">
      <TopBar to={`/find?cat=${r.category}`} title={CATEGORY[r.category].one} code={iata} />
      <div class="row" style={{ gap: '14px' }}>
        <IconTile icon={CATEGORY[r.category].icon} tone="sign" />
        <div class="col grow g2"><h1 class="t-h1 wrap-any">{r.name.value}</h1>{summaryOf(r) !== r.name.value && <p class="t-body-s c2">{summaryOf(r)}</p>}</div>
      </div>
      {r.name.local && <LocalName text={r.name.local} />}
      {!wifi && <div class="row" style={{ flexWrap: 'wrap' }}>{signText(r) && <LocationSign where={signText(r)} />}<Freshness {...(pill(claimFresh(r, 'existence', now)) ?? { status: 'unverified', label: 'Unverified' })} about={r.name.value} /></div>}
      {r.lifecycle !== 'active' && <Box tone="stale" icon="warning" title={r.lifecycle === 'closed' ? 'Marked closed' : 'Moved'}>{r.edits?.['@lifecycle'] ? 'You marked it on this phone.' : 'The shared data says so.'}</Box>}
      {disputes(r).map((d) => <Box key={d.field} tone="disputed" icon="warning" title={d.title}>{d.text}</Box>)}
      {typeof desc === 'string' && <p class="t-body-m">{desc}</p>}
      {r.steps && r.steps.length > 0 && (
        <>
          <Over>{wifi ? 'How to log in' : 'How to get there'}</Over>
          <ol class="card list">
            {r.steps.map((st, i) => <li key={i} class="item" data-top><span class="num">{i + 1}</span><span class="col grow g8" style={{ alignItems: 'flex-start' }}><span class="t-body-m c1">{st.text}</span>{st.where && <LocationSign where={st.where} />}</span></li>)}
          </ol>
        </>
      )}
      {r.safety?.note && <Box icon="shield-check">{r.safety.note}</Box>}
      {password && <Button kind="secondary" size="field" block icon="qr-code" href={`#/share/friend?wifi=${encodeURIComponent(r.id)}`}>Show join code</Button>}
      <Over>Fields</Over>
      <Fields r={r} />
      <div class="btns">
        <Button kind="secondary" size="field" icon="check" onClick={() => { void report(r, 'confirm', main, null, '', true).then(() => toast('Thanks. Saved, and waiting in Share.')); }}>{wifi ? 'It worked' : 'Still right'}</Button>
        <Button kind="secondary" size="field" icon="warning" onClick={() => { void report(r, 'failure', main, null, '', true).then(() => toast('Noted on this phone, and waiting in Share.')); }}>{wifi ? 'Didn’t work' : 'Not right'}</Button>
      </div>
      <button type="button" class="link center" onClick={() => openEvidence(r.id, main)}>View evidence · {ev + alt} {ev + alt === 1 ? 'source' : 'sources'}</button>
      <SampleNote center />
    </Screen>
  );
}

export function Fields({ r }: { r: MergedRecord }) {
  const now = useNow();
  const edits = r.edits ?? {};
  return (
    <div class="card list">
      {fieldRows(r).map(([f, c]) => {
        const fr = claimFresh(r, f, now);
        const e = edits[f];
        return (
          <div key={f} class="item">
            <span class="col grow g2">
              <span class="t-mono-s c3">{fieldLabel(f)}</span>
              <span class="t-label-m wrap-any">{c.scope === 'customer' && f === 'password' ? 'For customers. Ask the venue' : valueText(f, c.value)}</span>
              {e && <span class="t-body-s c3">{e.source === 'you' ? 'Your edit' : e.source === 'friend' ? 'From a friend' : `From ${e.author}`}{r.conflicts?.includes(f) ? ' · the shared value changed since' : ''} <button type="button" class="link" onClick={() => void dropEdit(e.key)}>Undo</button></span>}
            </span>
            {fr && <Freshness {...pill(fr)!} about={fieldLabel(f)} />}
          </div>
        );
      })}
      {Object.values(edits).filter((e) => e.field.startsWith('@')).map((e) => (
        <div key={e.key} class="item"><span class="col grow g2"><span class="t-mono-s c3">{e.source === 'you' ? 'You' : e.source === 'friend' ? 'From a friend' : e.author}</span><span class="t-label-m">{e.field === '@record' ? 'Added this place' : e.field === '@lifecycle' ? `Marked ${String(e.op.value)}` : e.op.note ?? 'Reported a problem'}</span></span><button type="button" class="link" onClick={() => void dropEdit(e.key)}>Undo</button></div>
      ))}
      {!fieldRows(r).length && !Object.keys(edits).length && <p class="t-body-m c2" style={{ padding: '14px 16px' }}>No more details are known.</p>}
    </div>
  );
}
