/* One Ed25519 key per install. The private half is non-extractable and never leaves this browser profile. */
import { db } from './db';
import { fromB64url, toB64url } from './b64';

const ALG = 'Ed25519';
let cached: CryptoKeyPair | null | undefined;

/** Null when this browser has no Ed25519. Discoveries are then stored unsigned and say so. */
export async function deviceKey(): Promise<CryptoKeyPair | null> {
  if (cached !== undefined) return cached;
  const d = await db();
  let pair = await d.get('keys', 'device');
  if (!pair) {
    try { pair = (await crypto.subtle.generateKey(ALG, false, ['sign', 'verify'])) as CryptoKeyPair; } catch { cached = null; return null; }
    await d.put('keys', pair, 'device');
  }
  cached = pair;
  return pair;
}
export async function publicKey(): Promise<string> {
  const p = await deviceKey();
  return p ? toB64url(new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey))) : '';
}
export async function sign(text: string): Promise<string> {
  const p = await deviceKey();
  return p ? toB64url(new Uint8Array(await crypto.subtle.sign(ALG, p.privateKey, new TextEncoder().encode(text)))) : '';
}
export async function verify(key: string, sig: string, text: string): Promise<boolean> {
  if (!key || !sig) return false;
  try {
    const k = await crypto.subtle.importKey('raw', fromB64url(key), ALG, false, ['verify']);
    return await crypto.subtle.verify(ALG, k, fromB64url(sig), new TextEncoder().encode(text));
  } catch { return false; }
}
