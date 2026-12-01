/* Discoveries as a link. The payload rides in the fragment, which browsers never send to a server. */
import { BASE } from './net';
import { fromB64url, toB64url } from './b64';

export const MAX_INFLATED = 256 * 1024;
async function pipe(bytes: Uint8Array<ArrayBuffer>, t: ReadableWritablePair<Uint8Array, BufferSource>, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(t as never).getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel(); throw new Error('Too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export async function pack(value: unknown): Promise<string> {
  return toB64url(await pipe(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('deflate-raw') as never, Infinity));
}
export async function unpack(s: string): Promise<unknown> {
  if (!/^[A-Za-z0-9_-]{1,65536}$/.test(s)) throw new Error('Not a share link');
  return JSON.parse(new TextDecoder().decode(await pipe(fromB64url(s), new DecompressionStream('deflate-raw') as never, MAX_INFLATED)));
}
export const shareUrl = (payload: string) => `${location.origin}${BASE}app/#d=${payload}`;
/** Finds the payload in a scanned or pasted link. Only the fragment matters, so a link from any deployment works. */
export function payloadOf(text: string): string | null {
  return /#d=([A-Za-z0-9_-]+)/.exec(text.trim())?.[1] ?? null;
}
export async function webShare(data: ShareData): Promise<boolean> {
  if (!navigator.share) return false;
  try { await navigator.share(data); return true; } catch (e) { return (e as DOMException).name === 'AbortError'; }
}
export function saveFile(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
