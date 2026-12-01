export function toB64url(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/** Standard base64 of UTF-8 text, which is what the GitHub Contents API expects. */
export const textToB64 = (t: string): string => {
  const u = toB64url(new TextEncoder().encode(t)).replace(/-/g, '+').replace(/_/g, '/');
  return u + '='.repeat((4 - (u.length % 4)) % 4);
};
export const b64ToText = (s: string): string => new TextDecoder().decode(fromB64url(s.replace(/\s/g, '').replace(/=+$/, '')));
