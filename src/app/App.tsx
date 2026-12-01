import { useEffect, useState } from 'preact/hooks';
import { useRoute } from './router';
import { Gallery } from './screens/Gallery';
import { TabBar } from '../components/TabBar';
import { Button, DataStatus, PlaceRow } from '../components/bits';
import { CATEGORY, signText } from '../lib/labels';
import { search } from '../lib/search';
import { download, useStore } from './state';

export function App() {
  const route = useRoute();
  const ready = useStore((s) => s.ready);
  if (route.path[0] === 'dev') return <Gallery />;
  if (!ready) return null;
  return route.path[0] === 'find' ? <Find /> : <Pick />;
}
function Pick() {
  const s = useStore((x) => x);
  const [sel, setSel] = useState<string[]>([]);
  return (
    <main class="screen">
      <DataStatus state={s.conn === 'online' ? 'online' : s.conn === 'portal' ? 'portal' : 'none'}>{s.conn === 'portal' ? 'Wi-Fi login page detected' : s.conn}</DataStatus>
      <h1 class="t-display-m">Pick your airports</h1>
      {s.index?.airports.map((a) => (
        <label key={a.iata}><input type="checkbox" aria-label={a.name} checked={sel.includes(a.iata)} onChange={() => setSel(sel.includes(a.iata) ? sel.filter((x) => x !== a.iata) : [...sel, a.iata])} />{a.name}
          {s.packs[a.iata] && <span> Verified</span>}{s.downloads[a.iata]?.error && <span role="alert">{s.downloads[a.iata]!.error}</span>}</label>
      ))}
      <Button onClick={() => void download(sel)} disabled={!sel.length}>Download</Button>
      <TabBar active="arrive" />
    </main>
  );
}
function Find() {
  const s = useStore((x) => x);
  const [q, setQ] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => { let on = true; if (q) void search(q, s.settings.airport).then((r) => { if (on) setIds(r); }); else setIds([]); return () => { on = false; }; }, [q]);
  return (
    <main class="screen">
      <input type="search" aria-label="Search" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      <div data-testid="results">{ids.map((id) => { const r = s.records[id.slice(0, 3)]?.[id]; return r && <PlaceRow key={id} icon={CATEGORY[r.category].icon} title={r.name.value} where={signText(r)} />; })}</div>
      <TabBar active="find" />
    </main>
  );
}
