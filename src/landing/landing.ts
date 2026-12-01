/* The only script on the landing page: the hero board re-rolls when pointed at, and the page names its own address. */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const still = matchMedia('(prefers-reduced-motion: reduce)');
const row = document.querySelector<HTMLElement>('.flap-row');

row?.addEventListener('pointerenter', () => {
  if (still.matches) return;
  for (const reel of row.querySelectorAll<HTMLElement>('.reel')) {
    if (reel.getAnimations().some((a) => a.playState === 'running')) return;
    [...reel.children].slice(1).forEach((g) => { g.textContent = GLYPHS[Math.floor(Math.random() * GLYPHS.length)]!; });
  }
  for (const reel of row.querySelectorAll('.reel')) for (const a of reel.getAnimations()) { a.cancel(); a.play(); }
});

const here = location.host + location.pathname.replace(/\/(index\.html)?$/, '');
for (const e of document.querySelectorAll('[data-host]')) e.textContent = `${here}/app/`;
for (const e of document.querySelectorAll('[data-host-app]')) e.textContent = `${here}/app · IST`;

export {};
