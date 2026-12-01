import { Icon, type IconName } from './Icon';

export type Tab = 'arrive' | 'find' | 'share' | 'data';
export const TABS: { id: Tab; label: string; icon: IconName; href: string }[] = [
  { id: 'arrive', label: 'Arrive', icon: 'airplane-landing', href: '#/trips' },
  { id: 'find', label: 'Find', icon: 'magnifying-glass', href: '#/find' },
  { id: 'share', label: 'Share', icon: 'share-network', href: '#/share' },
  { id: 'data', label: 'Data', icon: 'export', href: '#/data' },
];

export function TabBar({ active }: { active: Tab }) {
  return (
    <nav class="tabbar" aria-label="Main">
      {TABS.map((t) => (
        <a key={t.id} href={t.href} aria-current={t.id === active ? 'page' : undefined}>
          <Icon name={t.icon} size={22} fill={t.id === active} />
          <span>{t.label}</span>
        </a>
      ))}
    </nav>
  );
}
