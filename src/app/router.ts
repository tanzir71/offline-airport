import { useEffect, useState } from 'preact/hooks';

export interface Route { path: string[]; query: URLSearchParams; raw: string }

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  // Share payloads arrive as #d=<deflated base64url>, outside the route grammar.
  if (raw.startsWith('d=')) return { path: ['import'], query: new URLSearchParams({ d: raw.slice(2) }), raw };
  const [p = '', q = ''] = raw.split('?');
  return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q), raw };
}

export function useRoute(): Route {
  const [route, set] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => { set(parseHash(location.hash)); window.scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (hash: string) => { location.hash = hash; };
export function back(fallback: string) {
  if (history.length > 1 && sessionStorage.getItem('oa-nav')) history.back();
  else location.hash = fallback;
}
