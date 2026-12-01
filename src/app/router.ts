import { useEffect, useState } from 'preact/hooks';

export interface Route { path: string[]; query: URLSearchParams; raw: string }

/** A mangled percent sign in a pasted link must not stop the app from opening. */
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  // Share payloads arrive as #d=<deflated base64url>, outside the route grammar.
  if (raw.startsWith('d=')) return { path: ['import'], query: new URLSearchParams({ d: raw.slice(2) }), raw };
  const [p = '', q = ''] = raw.split('?');
  return { path: p.split('/').filter(Boolean).map(decode), query: new URLSearchParams(q), raw };
}

export function useRoute(): Route {
  const [route, set] = useState(() => parseHash(location.hash));
  useEffect(() => {
    let last = route.path.join('/');
    const on = () => { const r = parseHash(location.hash); set(r); if (r.path.join('/') !== last) { last = r.path.join('/'); window.scrollTo(0, 0); } };
    addEventListener('hashchange', on);
    // A change between the first render and this line would otherwise be lost.
    if (parseHash(location.hash).raw !== route.raw) on();
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (hash: string) => { location.hash = hash; };

/* Remembers in-app steps, so the back arrow never leaves the app by accident. */
const trail: string[] = [];
export function remember(raw: string): void {
  if (trail.at(-1) === raw) return;
  if (trail.at(-2) === raw) trail.pop(); else trail.push(raw);
}
export function back(fallback: string): void {
  if (trail.length > 1) history.back();
  else location.hash = fallback;
}
