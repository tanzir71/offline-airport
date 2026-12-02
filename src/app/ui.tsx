import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Icon, type IconName } from '../components/Icon';
import { DataStatus, IconTile, type DataState } from '../components/bits';
import { TabBar, type Tab } from '../components/TabBar';
import { dayMonth } from '../lib/time';
import { back } from './router';
import { checkUpdates } from './act';
import { updatesDue, useStore, type State } from './state';

export function Screen({ tab, gap, bare, night, children }: { tab?: Tab; gap?: 16 | 20; bare?: boolean; night?: boolean; children: ComponentChildren }) {
  return (
    <div class="frame" data-theme={night ? 'night' : undefined}>
      <main class="screen" data-gap={gap} data-bare={bare || undefined}>{children}</main>
      {tab && <TabBar active={tab} />}
    </div>
  );
}

export function TopBar({ title, right, to, code }: { title?: string; right?: ComponentChildren; to: string; code?: string }) {
  return (
    <header class="topbar">
      <a class="back" href={to} aria-label="Back" onClick={(e) => { e.preventDefault(); back(to); }}><Icon name="arrow-left" size={24} /></a>
      <span class="t-label-m">{title}</span>
      {right ?? (code && <span class="t-overline">{code}</span>)}
    </header>
  );
}
export const Over = ({ children, tone = 'c2', as = 'h2' }: { children: ComponentChildren; tone?: 'c1' | 'c2' | 'c3'; as?: 'h2' | 'p' | 'span' }) => {
  const Tag = as as 'h2';
  return <Tag class={`t-overline ${tone}`}>{children}</Tag>;
};
export function Head({ over, title, text, small, tight }: { over?: string; title: string; text?: ComponentChildren; small?: boolean; tight?: boolean }) {
  return (
    <div class="head" data-tight={tight || undefined}>
      {over && <p class="t-overline c2">{over}</p>}
      <h1 class="t-h1">{title}</h1>
      {text && <p class={`${small ? 't-body-s' : 't-body-m'} c2`}>{text}</p>}
    </div>
  );
}

export type Tone = 'sunken' | 'fresh' | 'aging' | 'stale' | 'disputed';
export function Box({ tone = 'sunken', icon, size, title, children, right }: { tone?: Tone; icon?: IconName; size?: 's' | 'l'; title?: string; children?: ComponentChildren; right?: ComponentChildren }) {
  return (
    <div class="box" data-tone={tone} data-size={size}>
      {icon && <Icon name={icon} size={size === 's' ? 18 : size === 'l' ? 22 : 20} />}
      <div class="col grow g2">
        {title && <span class="t-label-s tone">{title}</span>}
        {children && <div class="t-body-s">{children}</div>}
      </div>
      {right}
    </div>
  );
}

export interface ItemProps { icon?: IconName; tile?: boolean; lead?: ComponentChildren; title: string; text?: ComponentChildren; href?: string; external?: boolean; onClick?: () => void; disabled?: boolean; right?: ComponentChildren; tall?: boolean; top?: boolean; tight?: boolean }
export function Item({ icon, tile, lead, title, text, href, external, onClick, disabled, right, tall, top, tight }: ItemProps) {
  const inner = (
    <>
      {lead ?? (icon && (tile ? <IconTile icon={icon} /> : <Icon name={icon} size={22} />))}
      <span class="col grow g2"><span class="t-label-m">{title}</span>{text && <span class={`t-body-s ${disabled ? 'c3' : ''}`}>{text}</span>}</span>
      {right ?? ((href || onClick) && <Icon name="caret-right" size={18} />)}
    </>
  );
  const p = { class: 'item', 'data-tall': tall || undefined, 'data-top': top || undefined, 'data-tight': tight || undefined };
  if (href && !disabled) return <a {...p} href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{inner}</a>;
  if (onClick || disabled) return <button {...p} type="button" disabled={disabled} onClick={onClick}>{inner}</button>;
  return <div {...p}>{inner}</div>;
}

export function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return <label class="field"><span class="t-overline">{label}</span>{children}</label>;
}
export interface TextProps { value: string; onInput: (v: string) => void; mono?: boolean; type?: 'text' | 'password' | 'date' | 'time' | 'number'; placeholder?: string; maxLength?: number; min?: number; max?: number; required?: boolean; autocomplete?: string; children?: ComponentChildren }
export function Text({ value, onInput, mono, children, type = 'text', ...rest }: TextProps) {
  return <span class={`input ${mono ? 'mono' : ''}`}><input {...({ ...rest, type } as object)} autocapitalize="off" spellcheck={false} value={value} onInput={(e) => onInput(e.currentTarget.value)} />{children}</span>;
}
/** Reads the picked file and clears the input, so picking the same file again still counts. */
export function pickedFile(e: { currentTarget: HTMLInputElement }): File | undefined {
  const f = e.currentTarget.files?.[0];
  e.currentTarget.value = '';
  return f;
}
export function Segment<T extends string>({ value, options, onPick, size, label }: { value: T; options: [T, string][]; onPick: (v: T) => void; size?: 's'; label: string }) {
  return (
    <div class="segment" data-size={size} role="group" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}
export function Meter({ done, of }: { done: boolean[]; of?: number }) {
  const n = done.filter(Boolean).length;
  return <div class="meter6" role="img" aria-label={`${n} of ${of ?? done.length} done`}>{done.map((_, i) => <i key={i} data-on={i < n || undefined} />)}</div>;
}
/** A place's own name when it differs from the English one: what the sign says, and what to show a driver or a guard. */
export function LocalName({ text }: { text: string }) {
  return <div class="col g2"><span class="t-overline c3">Local name</span><span class="t-h3 wrap-any">{text}</span></div>;
}
/** Says where the data comes from: sample data while the dataset is a sample, open data otherwise. */
export function SampleNote({ center }: { center?: boolean }) {
  const sample = useStore((s) => s.index?.sample ?? Object.values(s.packs).some((p) => p.meta.sample));
  return <p class={`t-mono-s c3 ${center ? 'center' : ''}`}>{sample ? 'Sample data for design. Do not travel on it.' : 'Open data, checked where it says so. Signs on site come first.'}</p>;
}

export function packState(s: State): { state: DataState; label: string; onClick?: () => void } {
  const packs = Object.values(s.packs);
  if (s.conn === 'portal') return { state: 'portal', label: 'Wi-Fi login page detected' };
  if (!packs.length) return { state: 'none', label: 'No airports saved yet' };
  if (Object.values(s.downloads).some((d) => d.state === 'waiting' || d.state === 'running')) return { state: 'updating', label: 'Downloading…' };
  const due = updatesDue(s);
  if (due.length) return { state: 'updating', label: `Update ready · ${due.join(', ')}`, onClick: () => void checkUpdates() };
  return { state: 'ready', label: `Offline-ready · verified ${dayMonth(packs.map((p) => p.verified_at).sort()[0]!)}` };
}
export function StatusPill() {
  const s = useStore((x) => x);
  const p = packState(s);
  return <div class="row"><DataStatus state={p.state} onClick={p.onClick}>{p.label}</DataStatus></div>;
}

/** Bottom sheet: focus moves in, Escape and the scrim close it, focus goes back. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab' || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select,textarea')];
      const first = f[0], last = f.at(-1);
      if (!first || !last) return;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', key); document.body.style.overflow = ''; was?.focus?.(); };
  }, []);
  return (
    <>
      <button type="button" class="scrim" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref}>
        <button type="button" class="grabber" aria-label="Close" onClick={onClose} />
        {children}
      </div>
    </>
  );
}
