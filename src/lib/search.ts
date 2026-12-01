let worker: Worker | null = null;
let n = 0;
const pending = new Map<number, (ids: string[]) => void>();
function get(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../workers/search.worker.ts', import.meta.url), { type: 'module', name: 'search' });
    worker.onmessage = (e: MessageEvent<{ n: number; ids: string[] }>) => { pending.get(e.data.n)?.(e.data.ids); pending.delete(e.data.n); };
  }
  return worker;
}
/** Ranked record ids. Runs in a worker over the saved records plus the user's edits. */
export function search(q: string, airport: string | null): Promise<string[]> {
  return new Promise((resolve) => { pending.set(++n, resolve); get().postMessage({ type: 'query', n, q, airport }); });
}
export const refreshSearch = () => { get().postMessage({ type: 'refresh' }); };
