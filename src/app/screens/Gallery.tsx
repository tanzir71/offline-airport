import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { AppIcon, Logo } from '../../components/Logo';
import { Freshness } from '../../components/Freshness';
import { Button, CheckRow, Chip, DataStatus, IconTile, LocationSign, PlaceRow } from '../../components/bits';
import { TabBar } from '../../components/TabBar';
import { Sidebar } from '../../components/Sidebar';
import { Board, Flaps } from '../../components/Board';
import './gallery.css';

function Section({ name, note, children }: { name: string; note?: string; children: ComponentChildren }) {
  return (
    <section class="g-section">
      <h2 class="t-overline">{name}</h2>
      {note && <p class="t-body-s g-note">{note}</p>}
      {children}
    </section>
  );
}

/** Dev gallery (#/dev): every Foundations component, in the order of the Figma page. */
export function Gallery() {
  const [theme, setTheme] = useState<'day' | 'night' | 'auto'>('auto');
  const [run, setRun] = useState(0);
  const set = (t: typeof theme) => {
    setTheme(t);
    if (t === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
  };
  const [done, setDone] = useState(true);
  return (
    <main class="gallery">
      <header class="g-head">
        <h1 class="t-display-m">Components</h1>
        <div class="g-row">
          {(['auto', 'day', 'night'] as const).map((t) => <Chip key={t} on={theme === t} onClick={() => set(t)}>{t}</Chip>)}
        </div>
      </header>
      <Section name="Logo">
        <div class="g-logos"><Logo /><Logo tone="ivory" /></div>
        <AppIcon />
      </Section>
      <Section name="Freshness" note="Four-segment gauge: how much of the field’s time-to-live is left. Every fact carries one.">
        <div class="g-set">
          <Freshness status="verified" label="Checked 6 d ago" />
          <Freshness status="aging" label="Checked 52 d ago" />
          <Freshness status="stale" label="Stale · 7 mo" />
          <Freshness status="unverified" label="Unverified" />
          <Freshness status="disputed" label="Sources disagree" />
        </div>
      </Section>
      <Section name="Location sign" note="Airport-signage chip for structured location: terminal · level · side · near.">
        <LocationSign where="T1 · L2 · Airside · Near B12" />
      </Section>
      <Section name="Icon tile">
        <div class="g-set"><IconTile icon="toilet" /><IconTile icon="toilet" tone="sign" /></div>
      </Section>
      <Section name="Button">
        <div class="g-set">
          {(['primary', 'secondary', 'ghost'] as const).map((k) => (
            <>
              <Button kind={k}>Download for offline</Button>
              <Button kind={k} size="m">Download for offline</Button>
            </>
          ))}
        </div>
        <div class="g-set">
          <Button icon="download-simple">Download for offline</Button>
          <Button kind="secondary" size="m" icon="download-simple">Download for offline</Button>
        </div>
      </Section>
      <Section name="Chip">
        <div class="g-set"><Chip on>All</Chip><Chip>All</Chip></div>
      </Section>
      <Section name="Data status" note="Top-of-screen truth about the local copy and the network.">
        <div class="g-set">
          <DataStatus state="ready">Offline-ready · verified 30 Nov</DataStatus>
          <DataStatus state="portal">Wi-Fi login page detected</DataStatus>
          <DataStatus state="updating">Updating 3 airports · 62%</DataStatus>
        </div>
      </Section>
      <Section name="Check row">
        <div class="g-set">
          <div class="g-358"><CheckRow done={done} onToggle={() => setDone(!done)} title="Install your eSIM while online" sub="Profiles need internet to download." /></div>
          <div class="g-358"><CheckRow done={false} title="Install your eSIM while online" sub="Profiles need internet to download." /></div>
        </div>
      </Section>
      <Section name="Place row" note="List item for any amenity. Nested tile, sign and freshness are exposed.">
        <div class="g-358">
          <PlaceRow icon="toilet" title="Multifaith prayer room" where="T1 · L2 · Airside · Near B12" fresh={{ status: 'verified', label: 'Checked 6 d ago' }} meta="Ablution next door" />
        </div>
      </Section>
      <Section name="Tab bar">
        <div class="g-set g-col">
          {(['arrive', 'find', 'share', 'data'] as const).map((t) => <div class="g-390" key={t}><TabBar active={t} /></div>)}
        </div>
      </Section>
      <Section name="Split-flap board">
        <div class="g-board" key={run}>
          <Board size="s" label="Arrivals on this phone" rows={[
            [{ text: '23:40', width: 5 }, { text: 'IST', width: 3 }, { text: 'Verified', width: 8, tone: 'green' }],
            [{ text: '06:15', width: 5 }, { text: 'SIN', width: 3 }, { text: 'Verified', width: 8, tone: 'green' }],
            [{ text: '07:05', width: 5 }, { text: 'LHR', width: 3 }, { text: 'Aging', width: 8, tone: 'amber' }],
          ]} />
          <Flaps text="00:58" tone="amber" size="l" />
        </div>
        <Button kind="secondary" size="m" onClick={() => setRun(run + 1)}>Replay</Button>
      </Section>
      <Section name="Desktop sidebar">
        <div class="g-side">
          <Sidebar
            active="arrive"
            status={{ state: 'ready', label: 'Offline-ready · verified 30 Nov' }}
            airports={[
              { iata: 'IST', name: 'Istanbul', status: 'verified', label: '88%', href: '#/dev', current: true },
              { iata: 'SIN', name: 'Singapore Changi', status: 'verified', label: '91%', href: '#/dev' },
              { iata: 'LHR', name: 'London Heathrow', status: 'aging', label: '64%', href: '#/dev' },
            ]}
            storage={{ title: '3.9 MB on this device', detail: 'Persistent · verified 30 Nov' }}
          />
        </div>
      </Section>
    </main>
  );
}
