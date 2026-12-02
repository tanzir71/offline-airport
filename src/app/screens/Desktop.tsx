/* Desktop, from 1024 px: the shell with the sidebar, D01 airport workspace and D02 change-set review. */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Flaps } from '../../components/Board';
import { Freshness } from '../../components/Freshness';
import { Icon } from '../../components/Icon';
import { Sidebar } from '../../components/Sidebar';
import { Button, Chip, IconTile, LocationSign } from '../../components/bits';
import type { Tab } from '../../components/TabBar';
import { CATEGORY, METHOD, signText } from '../../lib/labels';
import type { MergedRecord } from '../../lib/overlay';
import { REPO } from '../../lib/repo';
import { accepted, type Review, type ReviewItem } from '../../lib/review';
import { search } from '../../lib/search';
import { copyText } from '../../lib/share';
import { airportNow, bytes, dayMonth, dayMonthTime, tripDate, ymdShort } from '../../lib/time';
import { ttlFor } from '../../lib/freshness';
import { report, toast } from '../act';
import { go } from '../router';
import { active, claimFresh, currentAirport, factsFresh, FILTERS, lastTrain, packHealth, passes, pill, placeFresh, rowMeta, stepFresh, summaryOf, tripFor, type Filter } from '../select';
import { set, TTL, useNow, useStore } from '../state';
import { LocalName, packState, SampleNote } from '../ui';
import { Essentials, NotSaved, STEP_ICON } from './Arrival';
import { useReview } from './Data';
import { disputes, Fields, TILES, tileFor } from './Find';
import { EvidenceCard } from './Sheets';

const wideQuery = typeof matchMedia === 'function' ? matchMedia('(min-width: 1024px)') : null;
export function useWide(): boolean {
  const [w, setW] = useState(!!wideQuery?.matches);
  useEffect(() => {
    const on = () => setW(!!wideQuery?.matches);
    wideQuery?.addEventListener('change', on);
    return () => wideQuery?.removeEventListener('change', on);
  }, []);
  return w;
}

export function Shell({ tab, iata, children }: { tab: Tab; iata: string | null; children: ComponentChildren }) {
  const s = useStore((x) => x);
  const now = useNow();
  const p = packState(s);
  const key = (iata: string) => (tripFor(s, iata, now)?.date ?? '9') + iata;
  const packs = Object.values(s.packs).sort((a, b) => key(a.iata).localeCompare(key(b.iata)));
  const total = packs.reduce((n, x) => n + x.bytes, 0);
  const last = packs.map((x) => x.verified_at).sort().at(-1);
  return (
    <div class="shell">
      <Sidebar
        active={tab}
        status={p}
        airports={packs.map((x) => { const h = packHealth(s, x, now); return { iata: x.iata, name: x.meta.short_name, status: h.status, label: `${factsFresh(s, x.iata, now)}%`, href: `#/airport/${x.iata}`, current: tab === 'arrive' && x.iata === iata }; })}
        storage={{ title: packs.length ? `${bytes(total)} on this device` : 'Nothing saved yet', detail: `${s.storage?.persisted ? 'Persistent' : 'Not persistent'}${last ? ` · verified ${dayMonth(last)}` : ''}` }}
      />
      <div class="shell-main">{children}</div>
    </div>
  );
}

const offset = (tz: string, now: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(now).find((x) => x.type === 'timeZoneName')?.value.replace('GMT', 'UTC') ?? '';

function ArrivalStrip({ iata }: { iata: string }) {
  const s = useStore((x) => x);
  const now = useNow();
  const trip = tripFor(s, iata, now);
  const train = lastTrain(s, iata);
  const p = s.packs[iata]!;
  const h = packHealth(s, p, now);
  const groups: { text: string; tone?: 'amber' | 'green' | 'red'; width?: number }[] = [
    { text: iata },
    { text: trip ? ymdShort(trip.date).toUpperCase().padStart(6, '0') : '-- ---' },
    { text: trip?.time ?? '--:--' },
    ...(train ? [{ text: `${train.line.replace(/^Metro /, '').slice(0, 3)} ${train.hm}`, tone: 'amber' as const }] : []),
    { text: h.word, tone: h.status === 'verified' ? ('green' as const) : h.status === 'aging' ? ('amber' as const) : ('red' as const), width: 8 },
  ];
  let at = 0;
  return (
    <section class="strip" aria-label="Arrival">
      <div class="col g2"><span class="t-overline amber">Arrival</span><span class="t-mono-s dim">on this device</span></div>
      {groups.map((g) => { const start = at; at += (g.width ?? g.text.length) + 1; return <Flaps key={g.text} text={g.text} tone={g.tone} width={g.width} size="xs" start={start} />; })}
    </section>
  );
}

type WTab = 'arrival' | 'places' | 'essentials' | 'history';
export function Workspace({ iata, tab, placeId, catId, nav }: { iata: string; tab: WTab; placeId: string | null; catId?: string | null; nav: 'arrive' | 'find' }) {
  const s = useStore((x) => x);
  const now = useNow();
  const [q, setQ] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  useEffect(() => {
    let on = true;
    if (q.trim()) void search(q, iata).then((r) => { if (on) setIds(r); }); else setIds([]);
    return () => { on = false; };
  }, [q, iata, s.records]);
  const p = s.packs[iata];
  if (!p) return <NotSaved iata={iata} />;
  const meta = p.meta;
  const all = active(s, iata);
  const country = s.countries[meta.country];
  const trip = tripFor(s, iata, now);
  const h = packHealth(s, p, now);
  // Nobody has picked the places by arrivals yet: list the ways out instead, and say so in the heading.
  const near = meta.nearest ? meta.nearest.map((id) => s.records[iata]?.[id]).filter((r): r is MergedRecord => !!r && r.lifecycle === 'active') : all.filter((r) => r.category === 'taxi' || r.category === 'metro' || r.category === 'bus');
  const minutes = airportNow(meta.tz, now).minutes;
  const tile = catId ? tileFor(catId) : null;
  const list = tab === 'arrival' ? near : (q.trim() ? ids.map((id) => s.records[iata]?.[id]).filter((r): r is MergedRecord => !!r && r.lifecycle === 'active') : all.filter((r) => !tile || tile.match(r))).filter((r) => passes(r, filter, minutes));
  const selected = (placeId && s.records[iata]?.[placeId]) || (tab === 'places' ? list[0] : near[0]);
  const here = (t: WTab) => (t === 'places' ? `#/find?at=${iata}` : `#/airport/${iata}${t === 'arrival' ? '' : `?tab=${t}`}`);
  const rowHref = (id: string) => (nav === 'find' ? `#/find?at=${iata}${catId ? `&cat=${catId}` : ''}&place=${encodeURIComponent(id)}` : `#/airport/${iata}?place=${encodeURIComponent(id)}`);
  return (
    <div class="work" data-pane>
      <main class="work-main">
        <header class="work-head">
          <span class="t-code-xl">{iata}</span>
          <div class="col grow g2">
            <h1 class="t-h1">{meta.name}</h1>
            <p class="t-body-s c2">{country?.name ?? meta.country} · {offset(meta.tz, now)}{trip ? <> · <a href={`#/trip/${trip.id}`}>you arrive {tripDate(trip.date)}, {trip.time}</a></> : <> · <a class="link" href={`#/trip/new?iata=${iata}`}>Add landing time</a></>}</p>
          </div>
          <Freshness status={h.status} label={`${factsFresh(s, iata, now)}% of facts fresh`} />
          <Button kind="secondary" size="field" icon="terminal-window" href={`#/data/agent?iata=${iata}`}>Hand to my agent</Button>
        </header>
        <ArrivalStrip iata={iata} />
        <nav class="chips wrap" aria-label="Sections">
          {([['arrival', 'Arrival card'], ['places', `All places · ${all.length}`], ['essentials', `${country?.name ?? 'Country'} essentials`], ['history', 'History']] as [WTab, string][]).map(([t, l]) => <a key={t} class="chip" data-on={t === tab ? 'true' : 'false'} aria-current={t === tab ? 'page' : undefined} href={here(t)}>{l}</a>)}
          <span class="ends">
            <a class="link" href={`#/airport/${iata}/before`}>Before you fly</a>
            {lastTrain(s, iata) && <a class="link" href={`#/airport/${iata}/night`}>Night plan</a>}
            <a class="link" href={`#/airport/${iata}/driver`}>Show to driver</a>
          </span>
        </nav>
        {tab === 'arrival' && (
          <>
            <h2 class="t-overline c2">First 30 minutes</h2>
            <div class="steps">
              {!meta.arrival_card && <section class="step"><div class="box" data-tone="stale" data-size="xs"><Icon name="warning" size={16} /><span class="t-body-s grow">Nobody has checked the Wi-Fi, fares or trains here yet.</span></div><p class="t-body-s c2">The places come from OpenStreetMap and Overture Maps. Follow the signs on site.</p></section>}
              {meta.arrival_card?.steps.map((st, i) => {
                const f = stepFresh(s, st, now);
                return (
                  <section key={st.kind} class="step">
                    <div class="row" style={{ gap: '10px' }}><IconTile icon={STEP_ICON[st.kind]} tone="sign" /><span class="t-overline c3">{i + 1} · {st.kind}</span></div>
                    <h3 class="t-h3">{st.title_wide ?? st.title}</h3>
                    <p class="t-body-s c2">{st.text_wide ?? st.text}</p>
                    <div class="row"><LocationSign where={st.where_wide ?? st.where} /></div>
                    <div class="box" data-tone="stale" data-size="xs"><Icon name="warning" size={16} /><span class="t-body-s grow">{st.warning_short ?? st.warning}</span></div>
                    <div class="row"><Freshness {...(pill(f) ?? { status: 'unverified', label: 'Unverified' })} label={f?.status === 'disputed' ? (st.disputed_label ?? f.label).replace('Network name', 'Name') : f?.label ?? 'Unverified'} about={st.title} /></div>
                  </section>
                );
              })}
            </div>
          </>
        )}
        {tab === 'places' && (
          <>
            <label class="search"><Icon name="magnifying-glass" size={20} /><input type="search" aria-label="Search places" placeholder="Toilets, water, prayer, ATM…" value={q} onInput={(e) => setQ(e.currentTarget.value)} /></label>
            <div class="chips wrap" role="group" aria-label="Filter">{FILTERS.map(([f, label]) => <Chip key={f} on={f === filter} onClick={() => setFilter(f)}>{label}</Chip>)}</div>
            <nav class="chips wrap" aria-label="Categories">
              <a class="chip" data-on={!tile ? 'true' : 'false'} href={`#/find?at=${iata}`}>Everything</a>
              {[...TILES, tileFor('more')!].map((t) => <a key={t.id} class="chip with-icon" data-on={tile?.id === t.id ? 'true' : 'false'} href={`#/find?at=${iata}&cat=${t.id}`}><Icon name={t.icon} size={16} />{t.label}</a>)}
            </nav>
          </>
        )}
        {(tab === 'arrival' || tab === 'places') && (
          <>
            <div class="split"><h2 class="t-overline c2">{tab === 'arrival' ? (meta.nearest ? 'Places near arrivals' : 'Taxis, trains and buses') : q.trim() ? 'Matches' : tile?.label ?? 'All places'}</h2><span class="t-mono-s c3">Showing {list.length} of {all.length}</span></div>
            <div class="table places" data-testid="results">
              <div class="tr th" aria-hidden="true"><span /><span>Place</span><span>Where</span><span>Freshness</span><span /></div>
              {list.map((r) => (
                <div key={r.id} class="tr" aria-current={r.id === selected?.id ? 'true' : undefined}>
                  <IconTile icon={CATEGORY[r.category].icon} />
                  <span class="col name"><a class="t-label-m" href={rowHref(r.id)}>{r.name.value}</a><span class="t-body-s c2">{[rowMeta(r), r.category === 'prayer_room' && typeof r.claims.hours?.value === 'string' ? r.claims.hours.value : ''].filter(Boolean).join(' · ')}</span></span>
                  <span class="where">{signText(r) && <LocationSign where={signText(r)} />}</span>
                  <span class="fr">{pill(placeFresh(r, now)) && <Freshness {...pill(placeFresh(r, now))!} about={r.name.value} />}</span>
                  <Icon name="caret-right" size={18} />
                </div>
              ))}
              {!list.length && <p class="t-body-m c2" style={{ padding: '16px' }}>{q.trim() ? `Nothing on this device matches “${q.trim()}”.` : 'Nothing here with this filter.'}</p>}
            </div>
          </>
        )}
        {tab === 'essentials' && country && <Essentials c={country} fx={s.fx} now={now} />}
        {tab === 'history' && <History iata={iata} />}
        <SampleNote />
      </main>
      <aside class="pane" aria-label="Details">{selected && <Detail r={selected} />}</aside>
    </div>
  );
}

function History({ iata }: { iata: string }) {
  const s = useStore((x) => x);
  const p = s.packs[iata]!;
  const mine = s.overlay.filter((e) => e.airport === iata).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const checked = active(s, iata).flatMap((r) => Object.values(r.claims).map((c) => ({ d: c.check_date, name: r.name.value }))).filter((x): x is { d: string; name: string } => !!x.d);
  const days = new Map<string, Set<string>>();
  for (const c of checked) days.set(c.d, (days.get(c.d) ?? new Set()).add(c.name));
  return (
    <>
      <h2 class="t-overline c2">On this device</h2>
      <div class="card list">
        <div class="item"><IconTile icon="shield-check" /><span class="col grow g2"><span class="t-label-m">Pack verified</span><span class="t-mono-s c3">{dayMonthTime(p.verified_at)} · sha256 {p.sha256.slice(0, 8)}</span></span></div>
        <div class="item"><IconTile icon="download-simple" /><span class="col grow g2"><span class="t-label-m">Pack saved</span><span class="t-mono-s c3">{dayMonthTime(p.saved_at)} · {bytes(p.bytes)}</span></span></div>
        {mine.map((e) => <div key={e.key} class="item"><IconTile icon="pencil-simple" /><span class="col grow g2"><a class="t-label-m" href={`#/place/${e.record_id}`}>{s.records[iata]?.[e.record_id]?.name.value ?? e.record_id}</a><span class="t-mono-s c3">{dayMonthTime(e.updatedAt)} · {e.source === 'you' ? 'you' : e.author} · {e.op.op.replace('_', ' ')}{e.op.field ? ` ${e.op.field}` : ''}</span></span></div>)}
      </div>
      <h2 class="t-overline c2">Last checks in the shared data</h2>
      <div class="card list">
        {[...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 10).map(([d, names]) => <div key={d} class="item"><span class="t-mono-m" style={{ width: '72px' }}>{ymdShort(d)}</span><span class="t-body-s c2 grow">{[...names].slice(0, 4).join(', ')}{names.size > 4 ? ` and ${names.size - 4} more` : ''}</span></div>)}
      </div>
    </>
  );
}

function Detail({ r }: { r: MergedRecord }) {
  const wifi = r.category === 'wifi_network';
  const main = wifi ? 'ssid' : 'existence';
  const c = r.claims[main];
  const keys = c ? [...new Set([...c.evidence, ...(c.alternates ?? []).flatMap((a) => a.evidence)])] : [];
  const ev = r.evidence[keys[0] ?? ''];
  const desc = r.claims.description?.value;
  const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  return (
    <>
      <div class="row" style={{ gap: '10px' }}><IconTile icon={CATEGORY[r.category].icon} tone="sign" /><div class="col grow g2"><p class="t-overline c3">{CATEGORY[r.category].one}</p><h2 class="t-h2 wrap-any">{r.name.value}</h2></div></div>
      {r.name.local && <LocalName text={r.name.local} />}
      {signText(r) && <div class="row"><LocationSign where={signText(r)} /></div>}
      {typeof desc === 'string' ? <p class="t-body-m">{desc}</p> : summaryOf(r) && <p class="t-body-m">{summaryOf(r)}</p>}
      {disputes(r).map((d) => <div key={d.field} class="box" data-tone="disputed"><Icon name="warning" size={20} /><div class="col grow g2"><span class="t-label-s tone">{d.title}</span><span class="t-body-s">{d.text}</span></div></div>)}
      {r.steps?.map((st, i) => <div key={i} class="row top"><span class="num">{i + 1}</span><span class="col grow g4" style={{ alignItems: 'flex-start' }}><span class="t-body-s c1">{st.text}</span>{st.where && <LocationSign where={st.where} />}</span></div>)}
      {r.safety?.note && <div class="box"><Icon name="shield-check" size={20} /><span class="t-body-s grow">{r.safety.note}</span></div>}
      <Fields r={r} />
      {ev && (
        <>
          <h3 class="t-overline c2">Evidence</h3>
          <div class="ev-mini">
            <p class="t-label-s">{ev.method === 'on_site_observation' ? 'On site' : hostOf(ev.url)} · {METHOD[ev.method].toLowerCase()}</p>
            {ev.quote && <blockquote class="quote sm">{ev.quote}</blockquote>}
            <p class="t-body-s c2">{ev.verifier.kind === 'crowd' ? `Confirmed on site by ${ev.verifier.name}` : ev.method === 'osm' || ev.method === 'overture' ? `Copied from the map ${dayMonth(ev.retrieved_at)} by ${ev.verifier.name}` : `Checked ${dayMonth(ev.retrieved_at)} by ${ev.verifier.name}`}{ev.sample ? ' · sample evidence' : ''}</p>
            {keys.length > 1 && <button type="button" class="link" style={{ alignSelf: 'flex-start' }} onClick={() => set({ sheet: { kind: 'evidence', id: r.id, field: main } })}>View all {keys.length} sources</button>}
          </div>
        </>
      )}
      <div class="btns">
        <Button kind="secondary" size="field" icon="check" onClick={() => { void report(r, 'confirm', main, null, '', true).then(() => toast('Thanks. Saved, and waiting in Share.')); }}>It worked</Button>
        <Button kind="secondary" size="field" onClick={() => set({ sheet: { kind: 'correct', id: r.id, field: r.claims.summary ? 'summary' : main } })}>Edit</Button>
      </div>
    </>
  );
}

/* ---- D02 ---- */
const short = (op: ReviewItem) => {
  const id = op.op?.record_id ?? '';
  const cat = (id.split(':')[1] ?? '').replace('wifi_network', 'wifi').replace('currency_exchange', 'exchange').replace('sim_kiosk', 'sim_desk');
  const f = op.op?.op === 'set_lifecycle' ? 'lifecycle' : op.op?.op === 'add_record' ? 'new' : (op.op?.field ?? '').replace('time_limit_minutes', 'time_limit').replace('last_departure', 'last_train');
  return `${cat} · ${f}`;
};
export function checksFor(r: Review, i: ReviewItem | undefined): { label: string; ok: boolean }[] {
  const code = (c: string[]) => !!i?.errors.some((e) => c.includes(e.code));
  const records = new Set(r.items.map((x) => x.op?.record_id).filter(Boolean)).size;
  return [
    { label: 'Schema valid', ok: !!i?.op && !code(['E_SCHEMA']) },
    { label: 'Inside the airport boundary', ok: !code(['E_GEO_OUTSIDE', 'E_LOCATION_TERMINAL', 'E_LOCATION_LEVEL', 'E_LOCATION_GATE', 'E_LOCATION_GATE_LANDSIDE']) },
    { label: 'Quote found in snapshot', ok: i?.quote === true },
    { label: 'No ids deleted or renamed', ok: !code(['E_ID_UNKNOWN', 'E_ID_MISMATCH', 'E_ID_EXISTS']) },
    { label: `1 airport, ${records} ${records === 1 ? 'record' : 'records'} (max 25)`, ok: !r.fatal.some((n) => n.code === 'E_TOO_MANY_RECORDS') && !code(['E_MORE_THAN_ONE_AIRPORT']) },
    { label: 'Text cleaned of hidden characters', ok: !code(['E_TEXT_HIDDEN_CHARS', 'E_TEXT_HTML']) },
  ];
}
export function ReviewWide({ iata }: { iata: string }) {
  const s = useStore((x) => x);
  const now = useNow();
  const { review: r, loaded, imported, take, setTake, apply, exportPr, count, discard } = useReview(iata);
  const [sel, setSel] = useState<number | null>(null);
  const path = useMemo(() => (r ? `patches/${r.airport}/${r.created.slice(0, 10)}-${r.author.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json` : ''), [r?.created, r?.author]);
  if (!r) return <div class="work"><main class="work-main">{loaded && <><h1 class="t-h1">Nothing to review</h1><p class="t-body-m c2">Hand a task to your agent, then paste its answer.</p><div><Button size="field" href={`#/data/agent?iata=${iata}`}>Hand to my agent</Button></div></>}</main></div>;
  const evid = r.items.filter((i) => !i.op || i.op.evidence);
  const found = evid.filter((i) => i.quote === true).length;
  const bad = r.items.filter((i) => i.errors.length).length;
  const item = r.items.find((i) => i.index === sel) ?? r.items.find((i) => i.op?.op === 'set_lifecycle') ?? r.items.find((i) => i.op) ?? r.items[0];
  const still = r.stillDue ?? Object.values(s.records[iata] ?? {}).flatMap((x) => Object.keys(x.claims).map((f) => claimFresh(x, f, now))).filter((f) => f && f.status !== 'verified').length - count;
  const openPr = async () => {
    const cs = accepted(r, take);
    if (!cs?.ops.length || !REPO) return;
    const text = `${JSON.stringify(cs, null, 2)}\n`;
    const base = `https://github.com/${REPO}/new/main?filename=${encodeURIComponent(path)}`;
    const full = `${base}&value=${encodeURIComponent(text)}`;
    if (full.length <= 7000) { window.open(full, '_blank', 'noopener'); return; }
    window.open(base, '_blank', 'noopener');
    toast((await copyText(text)) ? 'The change set is on your clipboard. Paste it into the new file.' : 'Export the change set and paste it into the new file.');
  };
  return (
    <div class="work" data-pane>
      <main class="work-main">
        <header class="work-head">
          <IconTile icon="terminal-window" tone="sign" />
          <div class="col grow g2"><h1 class="t-h1">Review agent changes · {r.airport || iata}</h1><p class="t-mono-s c3">{path} · imported {imported ? dayMonthTime(imported).split(', ')[1] : 'now'} · nothing applied yet</p></div>
          <button type="button" class="link" onClick={() => void discard().then(() => go(`/airport/${iata}`))}>Discard</button>
        </header>
        <div class="stats">
          <div class="stat"><b>{r.items.length}</b><span>Proposed</span></div>
          <div class="stat c-fresh"><b>{found} / {evid.length}</b><span>Quote found in snapshot</span></div>
          <div class="stat c-stale"><b>{bad}</b><span>Rejected by checks</span></div>
          <div class="stat c-aging"><b>{Math.max(0, still)}</b><span>Still due after this</span></div>
        </div>
        {r.fatal.map((n) => <div key={n.code + n.where} class="box" data-tone="stale"><Icon name="warning" size={20} /><span class="col"><span class="t-mono-s tone">{n.code}</span><span class="t-body-s">{n.message}</span></span></div>)}
        <div class="table diff">
          <div class="tr th" aria-hidden="true"><span>Field</span><span>Current</span><span>Proposed</span><span>Evidence</span><span>Decision</span></div>
          {r.items.map((i) => {
            const rec = i.op && s.records[iata]?.[i.op.record_id];
            const cur = rec && i.op?.field ? claimFresh(rec, i.op.field, now) : null;
            const rejected = i.errors.length > 0;
            const t = take[i.index];
            const disputed = cur?.status === 'disputed';
            return (
              <div key={i.index} class="tr" data-bad={rejected || undefined} aria-current={i.index === item?.index ? 'true' : undefined}>
                <span class="col g2"><button type="button" class="t-mono-s pickrow" onClick={() => setSel(i.index)}>{i.op ? short(i) : i.label.toLowerCase()}</button><span class="t-body-s c3">{rec ? rec.name.value.replace(/ to .*/, '') : i.op?.record?.name.value ?? i.label.split(' · ')[0]}</span></span>
                <span class="col g2" style={{ alignItems: 'flex-start' }}><span class="t-body-m c2 wrap-any" style={i.cut && t === 'theirs' ? { textDecoration: 'line-through' } : undefined}>{i.op?.op === 'set_lifecycle' ? rec?.lifecycle : i.oldText}</span>{cur && (cur.status === 'unverified' || disputed) && <Freshness {...pill(cur)!} label={disputed ? 'Disputed' : cur.label} />}</span>
                <span class={`t-label-m wrap-any ${rejected ? 'c3' : ''}`}>{i.op?.op === 'confirm' ? (disputed ? i.oldText : `${i.oldText} · re-verified`) : i.op?.op === 'set_lifecycle' ? String(i.op.value) : i.newText}</span>
                <span class="col g2">
                  <span class={`row t-body-s ${rejected ? 'c-stale' : 'c2'}`} style={{ gap: '6px' }}><Icon name={rejected || i.quote !== true ? 'warning' : 'check'} size={14} class={rejected ? 'c-stale' : i.quote ? 'c-fresh' : 'c-aging'} />{rejected ? (i.errors[0]!.code.includes('QUOTE') ? 'No quote' : 'Failed a check') : i.op?.evidence ? <a href={i.op.evidence.archived_url ?? i.op.evidence.url} target="_blank" rel="noopener noreferrer">{i.host}</a> : 'No evidence'}</span>
                  {rejected && <span class="t-mono-s c-stale wrap-any">{i.errors[0]!.code.startsWith('E_EVIDENCE_') ? <>E_EVIDENCE_<wbr />{i.errors[0]!.code.slice(11)}</> : i.errors[0]!.code}</span>}
                  {!rejected && i.op?.evidence && i.quote !== true && <span class="t-mono-s c-aging">quote not checked</span>}
                </span>
                <span>{rejected ? <span class="decide" data-tone="stale">Rejected</span> : <button type="button" class="decide" data-tone={t === 'theirs' ? 'on' : disputed ? 'disputed' : 'off'} aria-pressed={t === 'theirs'} aria-label={`${short(i)}: ${t === 'theirs' ? 'take theirs' : disputed ? 'keep disputed' : 'keep mine'}. Press to change`} onClick={() => { setTake(i.index, t === 'theirs' ? 'mine' : 'theirs'); setSel(i.index); }}>{t === 'theirs' ? 'Take theirs' : disputed ? 'Keep disputed' : 'Keep mine'}</button>}</span>
              </div>
            );
          })}
        </div>
        <div class="btns-inline">
          <Button size="field" disabled={!count} onClick={() => void apply()}>{count ? `Apply ${count} ${count === 1 ? 'change' : 'changes'}` : 'Nothing to apply'}</Button>
          <Button kind="secondary" size="field" icon="export" onClick={exportPr}>Export change set</Button>
          <Button kind="ghost" size="field" icon="github-logo" disabled={!REPO || !count} onClick={() => void openPr()}>Open pull request on GitHub</Button>
        </div>
      </main>
      <aside class="pane" aria-label="Selected change">
        {item && (
          <>
            <p class="t-overline c3">Selected change</p>
            <h2 class="t-h2">{item.label.split(' · ')[0]} → {item.op?.op === 'set_lifecycle' ? String(item.op.value) : item.op?.op === 'confirm' ? 're-verified' : item.newText || 'rejected'}</h2>
            <p class="t-mono-s c2">{item.op ? `${item.op.op} · ${item.op.op === 'set_lifecycle' ? 'record kept, not deleted' : item.op.field ?? 'new record'}` : 'could not be read'}</p>
            {item.op?.evidence && (
              <>
                <div class="snapshot">
                  <p class="row t-mono-s c3" style={{ gap: '6px' }}><i /><i /><i /><a class="grow clip" href={item.op.evidence.archived_url ?? item.op.evidence.url} target="_blank" rel="noopener noreferrer">{(item.op.evidence.archived_url ?? item.op.evidence.url).replace(/^https?:\/\//, '')}</a></p>
                  <Snippet item={item} />
                </div>
                <p class="t-body-s c2">{item.op.evidence.sample ? 'Sample quote for design. ' : ''}Quote check passes only when this exact text is found in the saved page text.</p>
                <EvidenceFacts item={item} now={now} />
              </>
            )}
            {item.errors.map((e) => <div key={e.code} class="box" data-tone="stale"><Icon name="warning" size={20} /><span class="col"><span class="t-mono-s tone wrap-any">{e.code}</span><span class="t-body-s">{e.message}</span></span></div>)}
            <p class="t-overline c3">Checks</p>
            <div class="checks">{checksFor(r, item).map((c) => <div key={c.label}><Icon name={c.ok ? 'check' : 'x'} size={16} class={c.ok ? 'c-fresh' : 'c-stale'} /><span class="t-body-s c1 grow">{c.label}<span class="visually-hidden">{c.ok ? ', passed' : ', failed'}</span></span></div>)}</div>
          </>
        )}
      </aside>
    </div>
  );
}
/** The saved page text with the quote marked. Grey bars stand for the rest of the page. */
function Snippet({ item }: { item: ReviewItem }) {
  const ev = item.op!.evidence!;
  const q = ev.quote ?? '';
  return (
    <>
      <span class="bar3" style={{ width: '98%' }} /><span class="bar3" style={{ width: '77%' }} /><span class="bar3" style={{ width: '88%' }} />
      <blockquote class="mark t-mono-s" data-found={item.quote === true || undefined}>“{q}”</blockquote>
      <span class="bar3" style={{ width: '93%' }} /><span class="bar3" style={{ width: '66%' }} />
      {ev.snippet && ev.snippet !== q && <details><summary class="t-mono-s c3">Saved text</summary><p class="t-mono-s c2 wrap-any" style={{ paddingTop: '6px' }}>{ev.snippet}</p></details>}
    </>
  );
}
function EvidenceFacts({ item, now }: { item: ReviewItem; now: Date }) {
  const [open, setOpen] = useState(false);
  const ev = item.op!.evidence!;
  const [, cat = ''] = item.op!.record_id.split(':');
  return open ? <EvidenceCard ev={ev} ttl={ttlFor(TTL, cat, item.op!.field ?? 'existence')} now={now} /> : <button type="button" class="link" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}>Source details</button>;
}

export const wideAirport = (s: Parameters<typeof currentAirport>[0], at: string | null) => (at && s.packs[at] ? at : currentAirport(s, new Date()));
