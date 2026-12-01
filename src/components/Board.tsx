import { useMemo } from 'preact/hooks';

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const rnd = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]!;

export type FlapTone = 'char' | 'amber' | 'green' | 'red' | 'violet' | 'dim';
export type FlapSize = 'xs' | 's' | 'm' | 'l';

function Cell({ char, i }: { char: string; i: number }) {
  const reel = useMemo(() => (char === ' ' ? [' '] : [char, rnd(), rnd(), rnd()]), [char]);
  return (
    <span class="flap" style={{ '--i': i }}>
      {reel.length > 1 ? (
        <span class="reel">{reel.map((g, k) => <span key={k}>{g}</span>)}</span>
      ) : null}
    </span>
  );
}

/** One run of split-flap cells. Each cell holds a reel of four glyphs, final glyph first, rolled in three 70 ms steps. */
export function Flaps({ text, tone = 'char', size = 'l', width, start = 0, label }: {
  text: string; tone?: FlapTone; size?: FlapSize; width?: number; start?: number; label?: string;
}) {
  const padded = (width ? text.padEnd(width).slice(0, width) : text).toUpperCase();
  return (
    <span class="flaps" data-tone={tone} data-flap-size={size} role="img" aria-label={label ?? text}>
      {[...padded].map((c, i) => <Cell key={`${i}${c}`} char={c} i={start + i} />)}
    </span>
  );
}

export interface BoardColumn { text: string; width: number; tone?: FlapTone }

export function Board({ rows, size = 's', label }: { rows: BoardColumn[][]; size?: FlapSize; label?: string }) {
  return (
    <div class="board" data-flap-size={size} role="group" aria-label={label}>
      {rows.map((cols, r) => {
        let at = r * 2;
        return (
          <div class="board-row" key={r}>
            {cols.map((c, k) => {
              const start = at;
              at += c.width;
              return <Flaps key={k} text={c.text} width={c.width} tone={c.tone} size={size} start={start} />;
            })}
          </div>
        );
      })}
    </div>
  );
}
