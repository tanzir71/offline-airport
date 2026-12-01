import { FILL, REGULAR, type IconName } from './icons.generated';

export type { IconName };

export function Icon({ name, size = 18, fill = false, class: cls = '' }: { name: IconName; size?: number; fill?: boolean; class?: string }) {
  const d = (fill && (FILL as Record<string, string>)[name]) || REGULAR[name];
  return (
    <svg class={`icon ${cls}`} width={size} height={size} viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
