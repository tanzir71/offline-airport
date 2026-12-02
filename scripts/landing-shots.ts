/* Product shots for the landing page, taken from the built app. Run `npm run preview` in another terminal first, then `npm run shots`. */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { ROOT } from './data';

const APP = process.env.SHOTS_URL ?? 'http://localhost:4173/app/';
const OUT = resolve(ROOT, 'src/landing/img');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, timezoneId: 'Europe/Istanbul', serviceWorkers: 'block', reducedMotion: 'reduce', colorScheme: 'light' });
const page = await ctx.newPage();
await page.clock.setFixedTime(new Date('2026-12-02T07:12:00Z'));
await page.goto(`${APP}#/pick`);
await page.getByRole('checkbox').first().waitFor();
// Real names, not the sample ones: İstanbul is spelled with a dotted capital.
for (const n of [/^.stanbul Airport$/, /Singapore Changi/, /London Heathrow/]) await page.getByRole('checkbox', { name: n }).first().check();
await page.getByRole('button', { name: 'Download', exact: true }).click();
await page.waitForTimeout(1500);
await page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('offline-airport'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = db.transaction(['trips', 'settings'], 'readwrite');
  const at = '2026-11-30T18:00:00Z';
  for (const t of [
    { id: 't-ist', iata: 'IST', date: '2026-12-14', time: '23:40', address: 'Sample address', checks: { esim: true }, updatedAt: at },
    { id: 't-sin', iata: 'SIN', date: '2027-03-03', time: '06:15', layover_h: 9, checks: {}, updatedAt: at },
    { id: 't-lhr', iata: 'LHR', date: '2027-03-04', time: '07:05', checks: {}, updatedAt: at },
  ]) tx.objectStore('trips').put(t);
  tx.objectStore('settings').put({ theme: 'day', onboarded: true, airport: 'IST', deviceName: 'this-phone' }, 'app');
  await new Promise((ok) => { tx.oncomplete = ok; });
  db.close();
});

async function shot(hash: string, w: number, h: number) {
  await page.setViewportSize({ width: w, height: Math.max(h, 900) });
  await page.goto('about:blank');
  await page.goto(APP + hash);
  await page.waitForTimeout(700);
  return page.screenshot({ clip: { x: 0, y: 0, width: w, height: h } });
}
async function save(png: Buffer, name: string, widths: number[]) {
  for (const w of widths) {
    const img = sharp(png).resize({ width: w });
    await img.clone().avif({ quality: 58, effort: 7, chromaSubsampling: '4:4:4' }).toFile(resolve(OUT, `${name}-${w}.avif`));
    await img.clone().webp({ quality: 82 }).toFile(resolve(OUT, `${name}-${w}.webp`));
  }
}
await save(await shot('#/airport/IST', 1440, 514), 'app-wide', [1120, 1680, 2240]);
await save(await shot('#/trips', 390, 700), 'app-phone', [406, 609]);
await browser.close();
