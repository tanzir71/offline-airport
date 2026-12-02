import type { ComponentChildren, TargetedMouseEvent } from 'preact';
import { Icon, type IconName } from './Icon';
import { Freshness, type FreshnessProps } from './Freshness';

export function LocationSign({ where }: { where: string }) {
  return <span class="sign">{where}</span>;
}

export function IconTile({ icon, tone = 'neutral' }: { icon: IconName; tone?: 'neutral' | 'sign' }) {
  return <span class="tile" data-tone={tone}><Icon name={icon} size={18} /></span>;
}

export interface ButtonProps {
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'l' | 'm' | 'xl' | 'field';
  icon?: IconName;
  block?: boolean;
  href?: string;
  external?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
  onClick?: (e: TargetedMouseEvent<HTMLElement>) => void;
  children: ComponentChildren;
  class?: string;
  /** The accessible name, when the visible text alone does not say which one ("Remove" in a list of airports). */
  label?: string;
}

export function Button({ kind = 'primary', size = 'l', icon, block, href, external, disabled, type = 'button', onClick, children, class: cls = '', label }: ButtonProps) {
  const inner = (
    <>
      {icon && <Icon name={icon} size={size === 'm' ? 14 : 16} />}
      {children}
    </>
  );
  const common = { class: `btn ${cls}`, 'data-kind': kind, 'data-size': size, 'data-block': block || undefined, 'aria-label': label };
  if (href) {
    return <a {...common} href={href} onClick={onClick} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{inner}</a>;
  }
  return <button {...common} type={type} disabled={disabled} onClick={onClick}>{inner}</button>;
}

export function Chip({ on, onClick, children }: { on?: boolean; onClick?: () => void; children: ComponentChildren }) {
  return <button type="button" class="chip" data-on={on ? 'true' : 'false'} aria-pressed={!!on} onClick={onClick}>{children}</button>;
}

const STATUS_ICON = { ready: 'shield-check', portal: 'warning', updating: 'download-simple', online: 'check', none: 'info' } as const;
export type DataState = keyof typeof STATUS_ICON;

/** With onClick, the pill is the action it names ("Update ready · SIN" downloads the update). */
export function DataStatus({ state, children, onClick }: { state: DataState; children: ComponentChildren; onClick?: () => void }) {
  const inner = <><Icon name={STATUS_ICON[state]} size={14} /><span>{children}</span></>;
  return onClick
    ? <button type="button" class="status" data-state={state} onClick={onClick}>{inner}</button>
    : <span class="status" data-state={state} role="status">{inner}</span>;
}

export function CheckRow({ done, title, sub, onToggle }: { done: boolean; title: string; sub?: string; onToggle?: () => void }) {
  return (
    <button type="button" class="check-row" role="checkbox" aria-checked={done} onClick={onToggle}>
      <span class="check-box">{done && <Icon name="check" size={12} />}</span>
      <span class="text">
        <span class="title">{title}</span>
        {sub && <span class="sub">{sub}</span>}
      </span>
    </button>
  );
}

export interface PlaceRowProps {
  icon: IconName;
  title: string;
  where?: string;
  fresh?: FreshnessProps;
  meta?: string;
  href?: string;
  tone?: 'neutral' | 'sign';
  selected?: boolean;
}

export function PlaceRow({ icon, title, where, fresh, meta, href, tone, selected }: PlaceRowProps) {
  return (
    <div class="place-row" aria-current={selected ? 'true' : undefined}>
      <IconTile icon={icon} tone={tone} />
      <div class="body">
        <h3 class="title">{href ? <a href={href}>{title}</a> : title}</h3>
        {where && <LocationSign where={where} />}
        {(fresh || meta) && (
          <div class="meta">
            {fresh && <Freshness {...fresh} about={fresh.about ?? title} />}
            {meta && <span class="meta-text">{meta}</span>}
          </div>
        )}
      </div>
      <Icon name="caret-right" size={16} />
    </div>
  );
}
