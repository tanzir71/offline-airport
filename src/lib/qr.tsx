import qrcode from 'qrcode-generator';

qrcode.stringToBytes = (s: string) => [...new TextEncoder().encode(s)];
/** Version-40 binary capacity at level L is 2,953 bytes; past about 1,200 a phone screen gets hard to scan. */
export const QR_MAX = 2900;
export const QR_COMFORT = 1200;

export function Qr({ text, label }: { text: string; label: string }) {
  const bytes = new TextEncoder().encode(text).length;
  const qr = qrcode(0, bytes > 400 ? 'L' : 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!qr.isDark(y, x)) continue;
    let w = 1;
    while (x + w < n && qr.isDark(y, x + w)) w++;
    d += `M${x} ${y}h${w}v1h-${w}z`;
    x += w - 1;
  }
  return <svg viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} shapeRendering="crispEdges"><path d={d} fill="#16191e" /></svg>;
}
