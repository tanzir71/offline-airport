import { render } from 'preact';
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/components.css';
import '../styles/screens.css';
import '../styles/desktop.css';
import { App } from './App';
import { boot, set } from './state';
import { startFlush } from './sync';
import { BASE } from '../lib/net';

render(<App />, document.getElementById('app')!);
void boot().then(startFlush);

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  const ask = e as Event & { prompt(): Promise<void> };
  set({ install: async () => { await ask.prompt(); set({ install: null }); } });
});
addEventListener('appinstalled', () => set({ install: null }));

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register(`${BASE}app/sw.js`, { scope: `${BASE}app/` }).then((reg) => {
    if (!reg) return;
    const offer = () => {
      const w = reg.waiting;
      if (!w || !navigator.serviceWorker.controller) return;
      set({ update: () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); w.postMessage('update'); } });
    };
    offer();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer));
  }).catch(() => { /* The app still works without it, online. */ });
}
