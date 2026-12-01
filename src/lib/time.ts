const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');

/** "30 Nov" in the phone's own time zone. */
export const dayMonth = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${M[d.getMonth()]}`; };
export const dayMonthTime = (iso: string) => { const d = new Date(iso); return `${dayMonth(iso)}, ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
/** "2026-12-14" → "Sun 14 Dec" (a calendar date, no zone involved). */
export const tripDate = (ymd: string) => { const d = new Date(`${ymd}T00:00:00Z`); return `${D[d.getUTCDay()]} ${d.getUTCDate()} ${M[d.getUTCMonth()]}`; };
/** "1 Dec 2026, 09:00 UTC" */
export const utcStamp = (iso: string) => { const d = new Date(iso); return `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`; };
export const ymdShort = (ymd: string) => `${Number(ymd.slice(8, 10))} ${M[Number(ymd.slice(5, 7)) - 1]}`;

/** Wall clock at the airport, so a phone still on home time gives the right answer. */
export function airportNow(tz: string, now = new Date()): { ymd: string; hm: string; minutes: number } {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const o = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { ymd: `${o.year}-${o.month}-${o.day}`, hm: `${o.hour}:${o.minute}`, minutes: Number(o.hour) * 60 + Number(o.minute) };
}
export const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
/** Minutes from now until a clock time, treating times up to 04:00 as the same night. */
export function minutesUntil(hm: string, nowMin: number): number {
  let d = toMin(hm) - nowMin;
  if (d < -12 * 60) d += 1440;
  if (d > 12 * 60 && toMin(hm) > nowMin && nowMin < 4 * 60) d -= 1440;
  return d;
}
export const span = (min: number) => (min < 60 ? `${min} m` : `${Math.floor(min / 60)} h ${p2(min % 60)} m`);
export function daysUntil(ymd: string, todayYmd: string): number {
  return Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${todayYmd}T00:00:00Z`)) / 86_400_000);
}
/** "24 h", "06:00–23:00" (may cross midnight). Null when the text is not a time range. */
export function openAt(hours: string, nowMin: number): boolean | null {
  if (/^24 ?h/.test(hours)) return true;
  const m = /^(\d{2}:\d{2})[–-](\d{2}:\d{2})$/.exec(hours);
  if (!m) return null;
  const a = toMin(m[1]!), b = toMin(m[2]!);
  return a <= b ? nowMin >= a && nowMin < b : nowMin >= a || nowMin < b;
}
export function bytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${Math.round(n / 1000)} KB`;
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(1)} MB`;
  return `${(n / 1_000_000_000).toFixed(n < 10_000_000_000 ? 1 : 0)} GB`;
}
