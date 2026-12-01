import { useEffect } from 'preact/hooks';
import { go, remember, useRoute, type Route } from './router';
import { Arrival, Driver, Night } from './screens/Arrival';
import { Agent, Data, Edits, Fork, ImportBackup, ReviewMobile } from './screens/Data';
import { Find, Place } from './screens/Find';
import { Gallery } from './screens/Gallery';
import { Pick, Saving, Welcome } from './screens/Onboard';
import { AddDiscovery, Friend, Import, Outbox } from './screens/Share';
import { Sheets } from './screens/Sheets';
import { Checklist, TripEdit, Trips } from './screens/Trips';
import { set, useStore } from './state';

function screenFor({ path, query }: Route, onboarded: boolean) {
  const [a, b, c] = path;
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
  useEffect(() => {
    if (theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => { set({ sheet: null }); remember(route.raw); }, [route.raw]);
  useEffect(() => { if (ready && !route.path.length && onboarded) go('/trips'); }, [ready, onboarded, route.raw]);
  if (route.path[0] === 'dev') return <Gallery />;
  if (!ready) return null;
  return (
    <div class="app">
      {screenFor(route, onboarded)}
      <Sheets />
      {toast && <div class="toast" role="status">{toast}</div>}
    </div>
  );
}
