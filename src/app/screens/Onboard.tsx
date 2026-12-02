/* M01 Welcome, M02 Pick, M03 Saving. */
import { useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Logo } from '../../components/Logo';
import { Button } from '../../components/bits';
import { bytes, dayMonth, tripDate } from '../../lib/time';
import type { IndexAirport } from '../../lib/types';
import { go } from '../router';
import { download, requestPersist, saveSettings, set, useStore, type State } from '../state';
import { Box, Head, Item, Over, SampleNote, Screen, StatusPill, TopBar } from '../ui';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
export const countWord = (n: number) => WORDS[n] ?? String(n);

export function Welcome() {
  const s = useStore((x) => x);
  const list = s.index?.airports ?? [];
  const countries = new Set(list.map((a) => a.country)).size;
  const steps: [string, string][] = [
    ['Add to Home Screen', 'iPhone keeps an installed app’s data. A browser tab can be wiped after 7 days unused.'],
    ['Pick your airports', list.length ? `${list.length} ${s.index?.sample ? 'sample ' : ''}airports in ${countries} countries.` : 'The busiest airports, one pack each.'],
    ['Download and verify', 'Every file is fingerprint-checked before it replaces the old one.'],
  ];
  const next = () => { void saveSettings({ onboarded: true }); go('/pick'); };
  return (
    <Screen gap={20} bare>
      <Logo />
      <div class="col g10" style={{ paddingTop: '20px' }}>
        <p class="t-overline c2">Works with no signal</p>
        <h1 class="t-display-m">Land with answers, not a signal.</h1>
        <p class="t-body-m c2">Cash, SIM, transport, toilets, prayer rooms, water and Wi-Fi for the airports you pick. Stored on this phone. No account, no server.</p>
      </div>
      <ol class="card list">
        {steps.map(([t, d], i) => (
          <li key={t} class="item" data-tall>
            <span class="num" data-size="26" data-on={i === 0 || undefined}>{i + 1}</span>
            <span class="col grow g2"><span class="t-label-m">{t}</span><span class="t-body-s">{d}</span></span>
          </li>
        ))}
      </ol>
      {s.install ? (
        <Button kind="secondary" size="xl" block icon="download-simple" onClick={() => void s.install!()}>Install Offline Airport</Button>
      ) : (
        <div class="box" style={{ padding: '10px 12px', gap: '6px', alignItems: 'center' }}>
          <p class="t-body-s c2 row" style={{ gap: '6px', flexWrap: 'wrap' }}>On iPhone, tap <Icon name="export" size={16} /> then “Add to Home Screen”.</p>
        </div>
      )}
      <div class="actions" style={{ paddingTop: '8px' }}>
        <Button size="xl" block onClick={() => { void requestPersist(); next(); }}>I’ve added it, continue</Button>
        <Button kind="ghost" size="xl" block class="t-label-s" onClick={next}>Continue in the browser</Button>
      </div>
    </Screen>
  );
}

function tripLine(s: State, iata: string): string | null {
  const t = s.trips.find((x) => x.iata === iata);
  if (!t) return null;
  return t.layover_h ? `layover ${tripDate(t.date)}, ${t.layover_h} h` : `arrive ${tripDate(t.date)}, ${t.time}`;
}
function AirportCard({ a, on, onToggle, s }: { a: IndexAirport; on: boolean; onToggle: () => void; s: State }) {
  const trip = tripLine(s, a.iata);
  const saved = s.packs[a.iata];
  return (
    <div class={`card pick ${on ? 'strong' : ''}`}>
      <input type="checkbox" aria-label={a.name} checked={on} onChange={onToggle} />
      <span class="code-box" data-size="l">{a.iata}</span>
      <span class="col grow g2">
        <span class="t-h3">{a.name}</span>
        <span class="t-body-s c2">{a.country_name}{trip ? ` · ${trip}` : ''}</span>
        <span class="t-mono-s c3">{bytes(a.bytes)} · {a.places} places{saved ? ` · saved ${dayMonth(saved.saved_at)}` : ''}</span>
        {on && !trip && <a class="link above" href={`#/trip/new?iata=${a.iata}`}>Add landing time</a>}
      </span>
      <span class="toggle" data-on={on || undefined} aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
    </div>
  );
}

export function Pick() {
  const s = useStore((x) => x);
  const [q, setQ] = useState('');
  const sel = s.pick;
  const toggle = (iata: string) => set({ pick: sel.includes(iata) ? sel.filter((x) => x !== iata) : [...sel, iata] });
  const all = s.index?.airports ?? [];
  const chosen = sel.map((i) => all.find((a) => a.iata === i)).filter((a): a is IndexAirport => !!a);
  // "istanbul airport" finds "İstanbul Airport", and "london heathrow" finds "Heathrow, London".
  const fold = (t: string) => t.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').toLowerCase();
  const words = fold(q).split(/[\s,]+/).filter(Boolean);
  const rest = all.filter((a) => { const hay = fold(`${a.iata} ${a.name} ${a.city} ${a.country_name}`); return !sel.includes(a.iata) && words.every((w) => hay.includes(w)); });
  const sameCity = chosen.flatMap((a) => a.same_city.map((c) => ({ ...c, country: a.country_name }))).filter((c) => !all.some((a) => a.iata === c.iata));
  const total = chosen.reduce((n, a) => n + a.bytes, 0);
  const codes = [...new Set(chosen.map((a) => a.country))];
  return (
    <>
      <Screen gap={16}>
        <TopBar to="/welcome" code="Step 2 of 3" />
        {s.conn === 'portal' && <StatusPill />}
        <Head title="Pick your airports" text="Where you land or connect. Each pack holds the arrival card, amenities and country essentials." />
        <label class="search"><Icon name="magnifying-glass" size={20} /><input type="search" aria-label="Search airports" placeholder="City, airport or code" value={q} onInput={(e) => setQ(e.currentTarget.value)} /></label>
        {chosen.length > 0 && <Over>{`Selected · ${chosen.length}`}</Over>}
        {chosen.map((a) => <AirportCard key={a.iata} a={a} on onToggle={() => toggle(a.iata)} s={s} />)}
        {sameCity.length > 0 && <Over>Same city</Over>}
        {sameCity.map((c) => (
          <div key={c.iata} class="card pick" aria-disabled="true">
            <span class="code-box" data-size="l">{c.iata}</span>
            <span class="col grow g2"><span class="t-h3">{c.name}</span><span class="t-body-s c2">{c.country} · same city, other airport</span><span class="t-mono-s c3">Not in this version</span></span>
            <span class="toggle" aria-hidden="true" />
          </div>
        ))}
        {rest.length > 0 && <Over>{chosen.length ? 'Other airports' : 'Airports'}</Over>}
        {rest.map((a) => <AirportCard key={a.iata} a={a} on={false} onToggle={() => toggle(a.iata)} s={s} />)}
        {!rest.length && words.length > 0 && <p class="t-body-m c2">Nothing matches “{q}”. This version holds {all.length} {s.index?.sample ? 'sample ' : ''}airports.</p>}
        {!all.length && <p class="t-body-m c2">{s.conn === 'offline' ? 'The airport list needs internet once. Connect, then come back.' : 'Loading the airport list.'}</p>}
        <div class="card pick">
          <span class="col grow g2"><span class="t-label-m">Offline map tiles</span><span class="t-body-s c2">Not in this version. Lists and directions work without them.</span></span>
          <button type="button" class="switch" role="switch" aria-checked="false" aria-label="Offline map tiles" disabled />
        </div>
        <SampleNote center />
      </Screen>
      <div class="bottombar">
        <div>
          <span class="col grow g2">
            <span class="t-label-m">{chosen.length ? `${countWord(chosen.length)} ${chosen.length === 1 ? 'airport' : 'airports'}` : 'Nothing picked yet'}</span>
            <span class="t-body-s c2">{chosen.length ? `${bytes(total)} · includes ${codes.join(' and ')} essentials` : 'Pick at least one'}</span>
          </span>
          <Button size="xl" icon="download-simple" disabled={!chosen.length} onClick={() => { void download([...sel]); go('/saving'); }}>Download</Button>
        </div>
      </div>
    </>
  );
}

export function Saving() {
  const s = useStore((x) => x);
  const list = Object.values(s.downloads);
  const done = list.length > 0 && list.every((d) => d.state === 'done' || d.state === 'error');
  const codes = [...new Set(list.map((d) => s.packs[d.iata]?.country ?? s.index?.airports.find((a) => a.iata === d.iata)?.country).filter((c): c is string => !!c))];
  const gotCountries = codes.length > 0 && codes.every((c) => s.countries[c]);
  const name = (iata: string) => s.index?.airports.find((a) => a.iata === iata)?.name ?? s.packs[iata]?.meta.name ?? iata;
  const leave = () => { void saveSettings({ onboarded: true }); go('/trips'); };
  const check = <Icon name="check" size={20} class="c-fresh" />;
  return (
    <Screen gap={16} bare>
      <TopBar to="/pick" code="Step 3 of 3" />
      {s.conn === 'portal' && <StatusPill />}
      <Head title="Saving for offline" text="Keep the app open. Each file is checked against its fingerprint before it is saved." />
      <ul class="card list" aria-live="polite">
        {list.map((d) => {
          const p = s.packs[d.iata];
          const pct = d.total ? Math.round((d.done / d.total) * 100) : 0;
          return (
            <li key={d.iata} class="item">
              <span class="code-box">{d.iata}</span>
              <span class="col grow g4">
                <span class="t-label-m">{name(d.iata)}</span>
                {d.state === 'running' && <span class="bar"><i style={{ width: `${pct}%` }} /></span>}
                {d.state === 'done' && p ? <span class="t-mono-s c-fresh">Verified · sha256 {p.sha256.slice(0, 4)}…{p.sha256.slice(-4)}</span>
                  : d.state === 'error' ? <span class="t-body-s c-stale" role="alert">{d.error}</span>
                  : <span class="t-mono-s c2">{d.state === 'waiting' ? 'Waiting' : `${bytes(d.done)} of ${bytes(d.total)}`}</span>}
              </span>
              {d.state === 'done' ? check : d.state === 'running' ? <span class="t-mono-m">{pct}%</span> : null}
            </li>
          );
        })}
        {codes.length > 0 && (
          <li class="item"><span class="code-box">{codes.slice(0, 3).join(' ')}</span><span class="col grow g4"><span class="t-label-m">Country essentials</span><span class={`t-mono-s ${gotCountries ? 'c-fresh' : 'c2'}`}>{gotCountries ? `Verified · ${s.countries[codes[0]!]!.essentials}` : 'Waiting'}</span></span>{gotCountries && check}</li>
        )}
        {list.length > 0 && <li class="item"><span class="code-box">FX</span><span class="col grow g4"><span class="t-label-m">Exchange rate snapshot</span><span class={`t-mono-s ${s.fx ? 'c-fresh' : 'c2'}`}>{s.fx ? `Verified · rates of ${dayMonth(s.fx.date)}` : 'Waiting'}</span></span>{s.fx && check}</li>}
        {!list.length && <li class="item"><span class="t-body-m">Nothing is downloading. Pick an airport first.</span></li>}
      </ul>
      {s.storage && (
        <div class="box" data-tone={s.storage.persisted ? 'fresh' : 'aging'} data-size="l">
          <Icon name="shield-check" size={22} />
          <div class="col grow g6">
            <span class="t-label-m tone">{s.storage.persisted ? 'Storage protected' : 'Storage not protected yet'}</span>
            <span class="t-body-s c1">{s.storage.persisted ? 'This phone agreed not to clear your packs automatically.' : 'The browser may clear packs when space runs low. Adding the app to your Home Screen usually protects them.'}</span>
            <span class="t-mono-s c2">{bytes(s.storage.used)} used · {bytes(s.storage.free)} free</span>
          </div>
        </div>
      )}
      <div class="card"><Item icon="clock" top title="Open the app the day before you fly" text="It re-checks your packs and resets the iPhone 7-day timer, so nothing is cleared while you travel." /></div>
      {list.some((d) => d.state === 'error') && <Button kind="secondary" size="field" block icon="arrow-clockwise" onClick={() => void download(list.filter((d) => d.state === 'error').map((d) => d.iata))}>Try again</Button>}
      <Button kind={done ? 'primary' : 'secondary'} size="field" block onClick={leave}>{done || !list.length ? 'Go to your trips' : 'Keep using the app while it finishes'}</Button>
    </Screen>
  );
}
