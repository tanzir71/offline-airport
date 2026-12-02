import { Icon } from './Icon';
import { Logo } from './Logo';
import { Freshness, type FreshStatus } from './Freshness';
import { TABS, type Tab } from './TabBar';
import { DataStatus, type DataState } from './bits';

export interface SidebarProps {
  active: Tab;
  status: { state: DataState; label: string; onClick?: () => void };
  airports: { iata: string; name: string; status: FreshStatus; label: string; href: string; current?: boolean }[];
  storage: { title: string; detail: string };
}

export function Sidebar({ active, status, airports, storage }: SidebarProps) {
  return (
    <aside class="sidebar">
      <a href="#/trips"><Logo /></a>
      <DataStatus state={status.state} onClick={status.onClick}>{status.label}</DataStatus>
      <nav aria-label="Main">
        {TABS.map((t) => (
          <a key={t.id} href={t.href} aria-current={t.id === active ? 'page' : undefined}>
            <Icon name={t.icon} size={20} fill={t.id === active} />
            {t.label}
          </a>
        ))}
      </nav>
      <h2 class="over">Your airports</h2>
      <div class="airports">
        {airports.map((a) => (
          <a key={a.iata} href={a.href} aria-current={a.current ? 'true' : undefined}>
            <span class="code">{a.iata}</span>
            <span class="name">{a.name}</span>
            <Freshness status={a.status} label={a.label} />
          </a>
        ))}
        {airports.length > 0 && <a class="manage" href="#/data">Update or remove airports</a>}
      </div>
      <div class="spacer" />
      <div class="storage"><b>{storage.title}</b><span>{storage.detail}</span></div>
    </aside>
  );
}
