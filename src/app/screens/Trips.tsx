/* M04 Trips, M06 Before you fly, and the trip form. */
import { useState } from 'preact/hooks';
import { Board, type BoardColumn } from '../../components/Board';
import { Freshness } from '../../components/Freshness';
import { Icon } from '../../components/Icon';
import { Button, CheckRow, LocationSign } from '../../components/bits';
import type { Trip } from '../../lib/db';
import { airportNow, bytes, dayMonth, daysUntil, tripDate } from '../../lib/time';
import { deleteTrip, saveTrip, toast, uuid } from '../act';
import { back, go } from '../router';
import { airportName, currentAirport, lastTrain, metaOf, packHealth, tripFor, tzOf, upcoming } from '../select';
import { get, recheckAll, useNow, useStore, type State } from '../state';
import { Field, Head, Meter, Over, SampleNote, Screen, StatusPill, Text, TopBar } from '../ui';

const TONE = { verified: 'green', aging: 'amber', stale: 'red' } as const;

const listAnd = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
export interface Check { id: string; title: string; sub: string; done: boolean; auto?: boolean; href?: string }
export function checklist(s: State, trip: Trip, now: Date): Check[] {
  const meta = metaOf(s, trip.iata);
  const c = meta ? s.countries[meta.country] : undefined;
  const saved = Object.values(s.packs);
  const packs = [...new Set([trip.iata, ...upcoming(s, now).map((t) => t.iata)])];
  const gotPacks = packs.every((i) => s.packs[i]);
  const cur = [...new Set(packs.map((i) => s.countries[s.packs[i]?.country ?? '']?.currency).filter((x): x is string => !!x))];
  const em = (c?.claims.emergency?.value as { number: string }[] | undefined)?.map((e) => e.number).join(', ');
  const landing = Date.parse(`${trip.date}T${trip.time}:00Z`);
  const lastCheck = s.packs[trip.iata] ? Date.parse(s.packs[trip.iata]!.verified_at) : 0;
  const dayBefore = landing - lastCheck < 48 * 3_600_000;
  return [
    { id: 'esim', title: 'Install your eSIM', sub: 'Profiles need internet to download.', done: !!trip.checks.esim },
    { id: 'packs', title: `Download ${listAnd(packs)} ${packs.length === 1 ? 'pack' : 'packs'}`, sub: gotPacks ? `Verified ${dayMonth(saved.map((p) => p.verified_at).sort()[0]!)} · ${bytes(packs.reduce((n, i) => n + s.packs[i]!.bytes, 0))}` : 'Not saved yet.', done: gotPacks, auto: true, href: '#/pick' },
    { id: 'fx', title: 'Snapshot exchange rates', sub: s.fx ? `${listAnd(cur)}${cur.length ? ', ' : ''}rates of ${dayMonth(s.fx.date)}` : 'Saved with your packs.', done: !!s.fx, auto: true },
    { id: 'address', title: `Save your hotel address${c && c.language.code !== 'en' ? ` in ${c.demonym}` : ''}`, sub: 'Shown full-screen to taxi drivers.', done: !!trip.address, auto: true, href: `#/trip/${trip.id}` },
    { id: 'emergency', title: `Note ${c?.name ?? 'the country'}’s emergency number`, sub: em ? `${em} is also saved on the Emergency card.` : 'Saved on the Emergency card.', done: !!trip.checks.emergency },
    { id: 'daybefore', title: 'Open this app the day before you fly', sub: 'Re-checks packs, resets the iPhone 7-day timer.', done: dayBefore, auto: true },
  ];
}
const HOME = ['address', 'daybefore', 'esim', 'packs', 'emergency', 'fx'];
const HOME_TEXT: Record<string, [string, string]> = { daybefore: ['Open the app the day before you fly', 'Re-checks packs, resets the iPhone timer.'] };
export function toggleCheck(trip: Trip, c: Check): void {
  if (c.auto) { if (c.href) go(c.href.slice(1)); else if (c.id === 'daybefore') toast('This ticks itself when you open the app in the last two days.'); return; }
  void saveTrip({ ...trip, checks: { ...trip.checks, [c.id]: !c.done } });
}

export function boardRows(s: State, now: Date): BoardColumn[][] {
  const row = (time: string, iata: string): BoardColumn[] => {
    const p = s.packs[iata];
    const h = p ? packHealth(s, p, now) : null;
    return [{ text: time, width: 5 }, { text: iata, width: 3 }, { text: h?.word ?? 'NOT SAVED', width: 8, tone: h ? TONE[h.status] : 'red' }];
  };
  const trips = upcoming(s, now).slice(0, 3);
  const rest = Object.keys(s.packs).filter((i) => !trips.some((t) => t.iata === i)).sort();
  return [...trips.map((t) => row(t.time, t.iata)), ...rest.slice(0, 3 - trips.length).map((i) => row('--:--', i))];
}

export function Trips() {
  const s = useStore((x) => x);
  const now = useNow();
  const trips = upcoming(s, now);
  const next = trips[0];
  const iata = next?.iata ?? currentAirport(s, now);
  const p = iata ? s.packs[iata] : undefined;
  const train = iata ? lastTrain(s, iata) : null;
  const steps = p?.meta.arrival_card?.steps ?? [];
  const checks = next ? checklist(s, next, now) : [];
  const left = HOME.map((id) => checks.find((c) => c.id === id)!).filter((c) => c && !c.done).slice(0, 2);
  const others = Object.values(s.packs).filter((x) => x.iata !== iata);
  return (
    <Screen tab="arrive" gap={16}>
      <StatusPill />
      <div class="split"><h1 class="t-h1">Trips</h1><a class="link" href="#/trip/new">Add a trip</a></div>
      {iata ? (
        <section class="arrive-card" aria-label="Next arrival">
          <p class="t-overline">Arrivals · on this phone</p>
          <Board rows={boardRows(s, now)} size="s" label="Arrivals board" />
          <div class="row" style={{ flexWrap: 'wrap', gap: '4px 8px' }}>
            <h2 class="t-label-m">{airportName(s, iata)}</h2>
            {next ? <a class="t-body-s dim" href={`#/trip/${next.id}`}>{tripDate(next.date)} · lands {next.time}</a> : <a class="t-body-s dim" href={`#/trip/new?iata=${iata}`}>Add your landing time</a>}
          </div>
          {train && <a href={`#/airport/${iata}/night`}><LocationSign where={`Last ${train.line} · ${train.hm}`} /></a>}
          {steps.length > 0 && (
            <div class="arrive-tiles">
              {steps.map((x) => <span key={x.kind}><b class="t-label-s">{{ connect: 'Wi-Fi', pay: 'Cash', ride: 'Ride' }[x.kind]}</b><span class="t-body-s dim">{x.short}</span></span>)}
            </div>
          )}
          {p ? <Button size="field" class="on-dark" block href={`#/airport/${iata}`}>Open arrival card</Button> : <Button size="field" class="on-dark" block icon="download-simple" href="#/pick">Download {iata}</Button>}
        </section>
      ) : (
        <div class="card pad">
          <p class="t-label-m">No airports on this phone yet</p>
          <p class="t-body-m c2">Pick where you land or connect. The answers stay here when the signal goes.</p>
          <Button size="field" block icon="plus" href="#/pick">Pick airports</Button>
        </div>
      )}
      {next && (
        <>
          <div class="split"><Over>{`Before you fly · ${checks.filter((c) => c.done).length} of ${checks.length}`}</Over><a class="link" href={`#/airport/${next.iata}/before`}>See all</a></div>
          <div class="card list plain">
            <Meter done={checks.map((c) => c.done)} />
            {left.map((c) => <CheckRow key={c.id} done={false} title={HOME_TEXT[c.id]?.[0] ?? c.title} sub={HOME_TEXT[c.id]?.[1] ?? c.sub} onToggle={() => toggleCheck(next, c)} />)}
            {!left.length && <p class="t-body-m c2" style={{ padding: '4px 16px 14px' }}>All done. You are ready to land.</p>}
          </div>
        </>
      )}
      {others.length > 0 && (
        <>
          <Over>Other airports</Over>
          <div class="card list">
            {others.map((x) => {
              const h = packHealth(s, x, now);
              return (
                <a key={x.iata} class="item" href={`#/airport/${x.iata}`}>
                  <span class="code-box" data-size="m">{x.iata}</span>
                  <span class="col grow g6" style={{ alignItems: 'flex-start' }}><span class="t-label-m">{x.meta.name}</span><Freshness status={h.status} label={h.label} /></span>
                  <Icon name="caret-right" size={18} />
                </a>
              );
            })}
          </div>
        </>
      )}
      {iata && <Button kind="secondary" size="field" block icon="plus" href="#/pick">Add an airport</Button>}
      <SampleNote center />
    </Screen>
  );
}

export function Checklist({ iata }: { iata: string }) {
  const s = useStore((x) => x);
  const now = useNow();
  const trip = tripFor(s, iata, now);
  const [busy, setBusy] = useState(false);
  if (!trip) return (
    <Screen tab="arrive" gap={16}>
      <TopBar to={`/airport/${iata}`} code={iata} />
      <Head over="While you still have internet" title="Before you fly" text="Add your landing time first, and this list follows your trip." />
      <Button size="xl" block icon="plus" href={`#/trip/new?iata=${iata}`}>Add landing time</Button>
    </Screen>
  );
  const list = checklist(s, trip, now);
  const days = daysUntil(trip.date, airportNow(tzOf(s, iata), now).ymd);
  const go_ = days > 1 ? `${days} days to go` : days === 1 ? 'Tomorrow' : days === 0 ? 'Today' : 'Landed';
  const refresh = async () => {
    setBusy(true);
    const r = await recheckAll();
    setBusy(false);
    toast(r.conn === 'online' ? (r.updated.length ? `Updated ${r.updated.join(', ')}. Every file verified.` : 'Every pack is current and verified.') : r.conn === 'portal' ? 'A Wi-Fi login page answered instead. Nothing was changed.' : r.bad.length ? `No internet, and ${r.bad.join(', ')} needs a fresh download.` : 'No internet. The packs on this phone are intact.');
  };
  return (
    <Screen tab="arrive" gap={16}>
      <TopBar to="/trips" right={<a class="t-overline" href={`#/trip/${trip.id}`} aria-label={`${iata}, ${go_}. Edit trip`}>{iata} · {go_}</a>} />
      <Head over="While you still have internet" title="Before you fly" text="Some fixes need a connection. Do them now; the arrival card assumes you did." />
      <Meter done={list.map((c) => c.done)} />
      <div class="card list">{list.map((c) => <CheckRow key={c.id} done={c.done} title={c.title} sub={c.sub} onToggle={() => toggleCheck(trip, c)} />)}</div>
      <Button size="xl" block icon="download-simple" disabled={busy} onClick={() => void refresh()}>{busy ? 'Checking every pack' : 'Refresh all packs now'}</Button>
    </Screen>
  );
}

export function TripEdit({ id, iata }: { id: string; iata: string | null }) {
  const s = useStore((x) => x);
  const cur = s.trips.find((t) => t.id === id);
  const options = [...new Set([...(s.index?.airports.map((a) => a.iata) ?? []), ...Object.keys(s.packs)])].sort();
  const [t, setT] = useState<Trip>(() => cur ?? { id: uuid(), iata: iata ?? currentAirport(get(), new Date()) ?? options[0] ?? 'IST', date: airportNow('UTC').ymd, time: '12:00', checks: {}, updatedAt: '' });
  const edit = (p: Partial<Trip>) => setT({ ...t, ...p });
  const save = async () => {
    const clean: Trip = { ...t };
    if (!clean.layover_h) delete clean.layover_h;
    if (!clean.address?.trim()) { delete clean.address; delete clean.address_note; } else if (!clean.address_note) clean.address_note = 'Saved by you';
    await saveTrip(clean);
    toast('Saved on this phone.');
    back('/trips');
  };
  return (
    <Screen bare gap={16}>
      <TopBar to="/trips" title={cur ? 'Edit trip' : 'Add a trip'} />
      <form class="col g16" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div class="card pad">
          <Field label="Airport"><span class="input"><select value={t.iata} onChange={(e) => edit({ iata: e.currentTarget.value })}>{options.map((i) => <option key={i} value={i}>{i} · {airportName(s, i)}</option>)}</select></span></Field>
          <div class="grid2">
            <Field label="Date you land"><Text type="date" required value={t.date} onInput={(v) => edit({ date: v })} /></Field>
            <Field label="Local time"><Text type="time" required value={t.time} onInput={(v) => edit({ time: v })} /></Field>
          </div>
          <Field label="Layover hours, if you only connect"><Text type="number" min={0} max={48} value={t.layover_h ? String(t.layover_h) : ''} onInput={(v) => edit({ layover_h: v ? Number(v) : undefined })} /></Field>
        </div>
        <div class="card pad">
          <Field label="Where you are going"><span class="input"><textarea rows={3} maxLength={240} placeholder="Hotel name, street, district" value={t.address ?? ''} onInput={(e) => edit({ address: e.currentTarget.value })} /></span></Field>
          <p class="t-body-s c2">Paste it in the local script from your booking. It is shown full-screen to the driver and never leaves this phone.</p>
        </div>
        <Button size="xl" block type="submit">Save trip</Button>
        {cur && <Button kind="danger" size="field" block icon="trash" onClick={() => { void deleteTrip(cur.id).then(() => go('/trips')); }}>Delete trip</Button>}
      </form>
    </Screen>
  );
}
