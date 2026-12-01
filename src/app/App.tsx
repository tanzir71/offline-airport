import { useEffect } from 'preact/hooks';
import { go, remember, useRoute, type Route } from './router';
import { Arrival, Driver, Night } from './screens/Arrival';
import { Agent, Data, Edits, Fork, ImportBackup, ReviewMobile } from './screens/Data';
import { Find, Place } from './screens/Find';
import { Gallery } from './screens/Gallery';
import { ReviewWide, Shell, useWide, wideAirport, Workspace } from './screens/Desktop';
import { Pick, Saving, Welcome } from './screens/Onboard';
import { AddDiscovery, Friend, Import, Outbox } from './screens/Share';
import { Sheets } from './screens/Sheets';
import { Checklist, TripEdit, Trips } from './screens/Trips';
import { get, set, useStore } from './state';
import type { Tab } from '../components/TabBar';

const TAB: Record<string, Tab> = { find: 'find', place: 'find', share: 'share', import: 'share', data: 'data' };
export const tabOf = ({ path: [a, , c] }: Route): Tab => (c === 'review' ? 'data' : TAB[a ?? ''] ?? 'arrive');
const WTABS = ['arrival', 'places', 'essentials', 'history'] as const;

function screenFor({ path, query }: Route, onboarded: boolean, wide: boolean) {
  const [a, b, c] = path;
  if (wide) {
    if (a === 'airport' && !c && b) return <Workspace iata={b.toUpperCase()} tab={WTABS.find((t) => t === query.get('tab')) ?? 'arrival'} placeId={query.get('place')} nav="arrive" />;
    if (a === 'airport' && c === 'review') return <ReviewWide key={b} iata={(b ?? '').toUpperCase()} />;
    const at = a === 'find' ? wideAirport(get(), query.get('at')) : a === 'place' ? (b ?? '').slice(0, 3) : null;
    if (at) return <Workspace key={at} iata={at} tab="places" placeId={a === 'place' ? b! : query.get('place')} catId={query.get('cat')} nav="find" />;
  }
  switch (a) {
    case undefined: return onboarded ? <Trips /> : <Welcome />;
    case 'welcome': return <Welcome />;
    case 'pick': return <Pick />;
    case 'saving': return <Saving />;
    case 'trips': return <Trips />;
    case 'trip': return <TripEdit key={b} id={b ?? 'new'} iata={query.get('iata')} />;
    case 'airport': {
      const iata = (b ?? '').toUpperCase();
      if (c === 'before') return <Checklist iata={iata} />;
      if (c === 'night') return <Night iata={iata} />;
      if (c === 'driver') return <Driver iata={iata} />;
      if (c === 'review') return <ReviewMobile key={iata} iata={iata} />;
      return <Arrival iata={iata} />;
    }
    case 'find': return <Find at={query.get('at')} catId={query.get('cat')} />;
    case 'place': return <Place key={b} id={b ?? ''} />;
    case 'share':
      if (b === 'add') return <AddDiscovery kind={query.get('kind')} />;
      if (b === 'friend') return <Friend wifi={query.get('wifi')} tab={query.get('tab')} />;
      return <Outbox />;
    case 'import': return <Import key={query.get('d') ?? ''} payload={query.get('d')} />;
    case 'data':
      if (b === 'edits') return <Edits />;
      if (b === 'import') return <ImportBackup />;
      if (b === 'agent') return <Agent iata={query.get('iata')} />;
      if (b === 'fork') return <Fork />;
      return <Data />;
    default: return <Trips />;
  }
}

export function App() {
  const route = useRoute();
  const ready = useStore((s) => s.ready);
  const onboarded = useStore((s) => s.settings.onboarded || Object.keys(s.packs).length > 0);
  const theme = useStore((s) => s.settings.theme);
  const toast = useStore((s) => s.toast);
  const wide = useWide();
  useEffect(() => {
    if (theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => { set({ sheet: null }); remember(route.raw); }, [route.raw]);
  useEffect(() => { if (ready && !route.path.length && onboarded) go('/trips'); }, [ready, onboarded, route.raw]);
  if (route.path[0] === 'dev') return <Gallery />;
  if (!ready) return null;
  const screen = screenFor(route, onboarded, wide);
  return (
    <div class="app">
      {wide && onboarded && route.path[0] !== 'welcome' ? <Shell tab={tabOf(route)} iata={route.path[0] === 'airport' ? (route.path[1] ?? '').toUpperCase() : null}>{screen}</Shell> : screen}
      <Sheets />
      {toast && <div class="toast" role="status">{toast}</div>}
    </div>
  );
}
