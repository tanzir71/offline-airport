/* M05 Arrival card, M07 Night plan, M14 Show to driver, country essentials. */
import { Flaps } from '../../components/Board';
import { Freshness } from '../../components/Freshness';
import { Icon, type IconName } from '../../components/Icon';
import { Button, IconTile, LocationSign, PlaceRow } from '../../components/bits';
import { freshness, ttlFor } from '../../lib/freshness';
import { CATEGORY, fieldLabel, signText, valueText } from '../../lib/labels';
import { airportNow, dayMonth, minutesUntil, toMin } from '../../lib/time';
import type { ArrivalStep, CountryPack, FxSnapshot } from '../../lib/types';
import { claimFresh, inWords, lastTrain, metaOf, pill, placeFresh, rowMeta, stepFresh, summaryOf, tripFor } from '../select';
import { TTL, useNow, useStore } from '../state';
import { Box, Head, Item, Over, SampleNote, Screen, TopBar } from '../ui';

export const STEP_ICON: Record<ArrivalStep['kind'], IconName> = { connect: 'wifi-high', pay: 'money', ride: 'subway' };

export function NotSaved({ iata, tab = 'arrive' }: { iata: string; tab?: 'arrive' | 'find' }) {
  return (
    <Screen tab={tab} gap={16}>
      <TopBar to="/trips" title={iata} code={iata} />
      <Head title={`${iata} is not on this phone`} text="Download the pack while you have internet. After that it opens with no signal." />
      <Button size="xl" block icon="download-simple" href="#/pick">Pick airports</Button>
    </Screen>
  );
}

export function Arrival({ iata }: { iata: string }) {
  const s = useStore((x) => x);
  const now = useNow();
  const p = s.packs[iata];
  if (!p) return <NotSaved iata={iata} />;
  const meta = p.meta;
  const country = s.countries[meta.country];
  const trip = tripFor(s, iata, now);
  const train = lastTrain(s, iata);
  const emergency = emergencyNumber(country);
  return (
    <Screen tab="arrive">
      <TopBar to="/trips" title={meta.name} code={iata} />
      <Head tight over="First 30 minutes" title="Connect, pay, ride" small text={meta.arrival_card ? `${meta.arrival_card.subtitle} · pack verified ${dayMonth(p.verified_at)}` : `Pack verified ${dayMonth(p.verified_at)}`} />
      {!meta.arrival_card && <NotChecked iata={iata} />}
      {meta.arrival_card?.steps.map((st, i) => (
        <section key={st.kind} class="card pad" aria-label={st.title}>
          <div class="row g12" style={{ gap: '12px' }}>
            <IconTile icon={STEP_ICON[st.kind]} tone="sign" />
            <div class="col g2 grow"><p class="t-overline c3">{i + 1} · {st.kind}</p><h2 class="t-h3">{st.title}</h2></div>
          </div>
          <p class="t-body-m">{st.text}</p>
          <div class="row"><LocationSign where={st.where} /></div>
          <Box tone="stale" icon="warning" size="s">{st.warning}</Box>
          <div class="row"><Freshness {...(pill(stepFresh(s, st, now)) ?? { status: 'unverified', label: 'Unverified' })} about={st.title} /></div>
        </section>
      ))}
      <div class="btns">
        <Button kind="secondary" size="field" icon="car" href={`#/airport/${iata}/driver`}>Show to driver</Button>
        {emergency && <Button kind="secondary" size="field" icon="phone" href={`tel:${emergency.number}`}>Emergency {emergency.number}</Button>}
      </div>
      <div class="card list">
        {train && <Item icon="moon" tile title="Night plan" text={`Last ${train.line} ${train.hm}. What to do if you miss it.`} href={`#/airport/${iata}/night`} />}
        <Item icon="check" tile title="Before you fly" text={trip ? 'Your checklist for this trip.' : 'Add a landing time to start the list.'} href={`#/airport/${iata}/before`} />
        <Item icon="magnifying-glass" tile title={`Find at ${iata}`} text="Toilets, water, prayer, ATMs and more." href={`#/find?at=${iata}`} />
      </div>
      {country && <Essentials c={country} fx={s.fx} now={now} />}
      <SampleNote center />
    </Screen>
  );
}

/** An airport whose Wi-Fi, fares and trains nobody has checked yet: say so rather than guess. */
export function NotChecked({ iata }: { iata: string }) {
  return (
    <section class="card pad" aria-label="Not checked yet">
      <Box tone="stale" icon="warning" size="s">Nobody has checked the Wi-Fi, fares or trains here yet.</Box>
      <p class="t-body-m">The places in this pack come from OpenStreetMap and Overture Maps. Follow the signs on site, and add what you find.</p>
      <div class="row"><Button kind="secondary" size="field" icon="magnifying-glass" href={`#/find?at=${iata}`}>Find places</Button></div>
    </section>
  );
}

export function emergencyNumber(c: CountryPack | undefined): { number: string; for: string } | null {
  const v = c?.claims.emergency?.value;
  return Array.isArray(v) && v[0] ? (v[0] as { number: string; for: string }) : null;
}

export function Essentials({ c, fx, now }: { c: CountryPack; fx: FxSnapshot | null; now: Date }) {
  const rate = fx?.rates[c.currency];
  return (
    <>
      <Over>{`${c.name} essentials`}</Over>
      <div class="card list">
        {Object.entries(c.claims).map(([f, cl]) => {
          const fr = freshness(cl, ttlFor(TTL, 'country', f), now);
          return (
            <div key={f} class="item">
              <span class="col grow g2"><span class="t-mono-s c3">{fieldLabel(f)}</span><span class="t-label-m">{valueText(f, cl.value)}</span></span>
              {fr && <Freshness status={fr.status} label={fr.label} />}
            </div>
          );
        })}
        {rate !== undefined && fx && <div class="item"><span class="col grow g2"><span class="t-mono-s c3">Exchange rate snapshot</span><span class="t-label-m">1 {fx.base} = {rate} {c.currency}</span></span><span class="t-mono-s c3">{dayMonth(fx.date)}</span></div>}
      </div>
    </>
  );
}

export function Night({ iata }: { iata: string }) {
  const s = useStore((x) => x);
  const now = useNow(10_000);
  const meta = metaOf(s, iata);
  if (!meta) return <NotSaved iata={iata} />;
  const train = lastTrain(s, iata);
  const local = airportNow(meta.tz, now);
  const left = train ? minutesUntil(train.hm, local.minutes) : 0;
  const gone = left <= 0 && left > -300;
  const recs = s.records[iata] ?? {};
  const plan = meta.night_plan;
  const alts = (plan?.alternatives ?? []).filter((a) => recs[a.record_id]?.lifecycle === 'active');
  const open = (plan?.open_all_night ?? []).map((id) => recs[id]).filter((r) => r?.lifecycle === 'active');
  if (!plan) return (
    <Screen tab="arrive" night>
      <TopBar to={`/airport/${iata}`} title={`Night plan · ${iata}`} right={<span style={{ color: 'var(--sign-fg)' }}><Icon name="moon" size={22} fill /></span>} />
      <Head tight over="Landing late" title="Not checked yet" text="Nobody has checked the last trains and night buses here yet." />
      <NotChecked iata={iata} />
      <SampleNote center />
    </Screen>
  );
  return (
    <Screen tab="arrive" night>
      <TopBar to={`/airport/${iata}`} title={`Night plan · ${iata}`} right={<span style={{ color: 'var(--sign-fg)' }}><Icon name="moon" size={22} fill /></span>} />
      <Head tight over={`Landing after ${plan.after}`} title={train && gone ? 'The last train has left' : train ? plan.headline : 'No train at night'} />
      {train && (
        <section class="night-block" aria-label={`Last ${train.line}`}>
          <p class="t-overline">Last {train.line}</p>
          <div class="row" style={{ gap: '12px' }}>
            <Flaps text={train.hm} size="l" tone={gone ? 'red' : 'amber'} label={`${train.hm}, ${inWords(left)}`} />
            <span class="t-body-m when" aria-live="polite">{left <= -300 ? `tonight, ${inWords(left + 1440)}` : inWords(left)}</span>
          </div>
          <p class="t-body-s">{!gone && left - train.allow < 0 ? `Too tight: allow about ${train.allow} minutes from the gate through passport control.` : `Allow about ${train.allow} minutes from the gate through passport control.`}</p>
        </section>
      )}
      <Over>{train ? 'If you miss it' : 'Ways into the city'}</Over>
      <div class="card list">
        {alts.map((a) => <Item key={a.record_id} icon={CATEGORY[recs[a.record_id]!.category].icon} tile title={a.title} text={a.text} href={`#/place/${a.record_id}`} right={<></>} />)}
      </div>
      <Over>Open all night</Over>
      <div class="card list">
        {open.map((r) => <PlaceRow key={r!.id} icon={CATEGORY[r!.category].icon} title={r!.name.value} where={signText(r!)} fresh={pill(r!.claims.hours ? claimFresh(r, 'hours', now) : placeFresh(r!, now))} meta={rowMeta(r!)} href={`#/place/${r!.id}`} />)}
      </div>
      <SampleNote center />
    </Screen>
  );
}
export const isNight = (after: string, minutes: number) => minutes >= toMin(after) || minutes < 5 * 60;

export function Driver({ iata }: { iata: string }) {
  const s = useStore((x) => x);
  const now = useNow();
  const meta = metaOf(s, iata);
  const c = meta ? s.countries[meta.country] : undefined;
  if (!meta || !c) return <NotSaved iata={iata} />;
  const trip = tripFor(s, iata, now);
  const phrase = (id: 'take_me' | 'meter') => c.phrases.find((p) => p.id === id);
  const take = phrase('take_me'), meter = phrase('meter'), em = emergencyNumber(c);
  const l = { lang: c.language.code, dir: c.language.dir };
  return (
    <Screen bare>
      <TopBar to={`/airport/${iata}`} title="Show to driver" right={<Icon name="translate" size={22} />} />
      <section class="driver-card">
        <p class="t-overline c3" {...l}>{c.language.name}</p>
        {take && <p class="t-display-m" {...l}>{take.text}</p>}
        {take && take.text !== take.en && <p class="t-body-m c2">{take.en}</p>}
        {!take && <p class="t-body-m c2">Nobody has checked a phrase in {c.language.name} yet. Show the address below.</p>}
        <hr />
        {trip?.address ? (
          <>
            <p class="t-h1 addr" {...l}>{trip.address}</p>
            <p class="t-mono-s c3">{trip.address_note}</p>
          </>
        ) : (
          <>
            <p class="t-body-m c2">No address saved for {iata} yet. Add it in the local script, and the driver reads it from here.</p>
            <Button size="field" icon="plus" href={trip ? `#/trip/${trip.id}` : `#/trip/new?iata=${iata}`}>Add an address</Button>
          </>
        )}
      </section>
      {meter && (
        <section class="card" style={{ padding: '20px', borderRadius: '12px' }}>
          <div class="col g6"><p class="t-h2" {...l}>{meter.text}</p>{meter.text !== meter.en && <p class="t-body-s c2">{meter.en}</p>}</div>
        </section>
      )}
      {em && (
        <div class="box" data-tone="stale" data-size="l" style={{ alignItems: 'center' }}>
          <Icon name="phone" size={24} fill />
          <div class="col grow g2"><span class="t-code-m tone">{em.number}</span><span class="t-body-s c1">Emergency in {c.name}: {em.for}</span></div>
          <Button size="field" href={`tel:${em.number}`}>Call</Button>
        </div>
      )}
      <SampleNote center />
    </Screen>
  );
}
