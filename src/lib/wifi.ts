/* The "WIFI:" text that phone cameras understand. */
const esc = (s: string) => s.replace(/([\\;,":])/g, '\\$1');
export interface WifiCode { ssid: string; password: string | null; type: string; enterprise: boolean }

export function wifiCode(ssid: string, password: string | null): string {
  return password ? `WIFI:T:WPA;S:${esc(ssid)};P:${esc(password)};;` : `WIFI:T:nopass;S:${esc(ssid)};;`;
}
export function parseWifi(text: string): WifiCode | null {
  if (!/^WIFI:/i.test(text)) return null;
  const f: Record<string, string> = {};
  let key = '', val = '', inKey = true, skip = false;
  for (const ch of text.slice(5)) {
    if (skip) { val += ch; skip = false; continue; }
    if (ch === '\\') { skip = true; continue; }
    if (inKey && ch === ':') { inKey = false; continue; }
    if (ch === ';') { if (key) f[key.toUpperCase()] = val; key = ''; val = ''; inKey = true; continue; }
    if (inKey) key += ch; else val += ch;
  }
  if (!f.S) return null;
  const type = (f.T ?? 'nopass').toUpperCase();
  // E/A/PH/I only appear on enterprise networks, whose credentials are personal.
  return { ssid: f.S.replace(/^"(.*)"$/, '$1'), password: f.P ? f.P.replace(/^"(.*)"$/, '$1') : null, type, enterprise: type.startsWith('WPA2-EAP') || !!f.E || !!f.I };
}
