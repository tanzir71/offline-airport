import { render } from 'preact';
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/components.css';
import { App } from './App';
import { boot, set } from './state';
import { BASE } from '../lib/net';

render(<App />, document.getElementById('app')!);
void boot();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register(`${BASE}app/sw.js`, { scope: `${BASE}app/` }).then((reg) => {
    const offer = () => {
      const w = reg.waiting;
      if (!w || !navigator.serviceWorker.controller) return;
      set({ update: () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); w.postMessage('update'); } });
    };
    offer();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer));
  });
}
