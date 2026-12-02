import { expect, test, type Page } from '@playwright/test';

// The sample data says Istanbul, the real data İstanbul: the live site runs this file too.
const IST = /^.stanbul Airport$/;
const pick = async (page: Page, name: string | RegExp) => { await page.goto('./app/#/pick'); await page.getByRole('checkbox', { name }).check(); await page.getByRole('button', { name: 'Download', exact: true }).click(); };
const packs = (page: Page) => page.evaluate(async () => {
  const d = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open('offline-airport'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = <T>(store: string, key?: string) => new Promise<T>((res) => { const t = d.transaction(store).objectStore(store); const q = key ? t.get(key) : t.count(); q.onsuccess = () => res(q.result as T); });
  const pick = (p: { sha256: string; saved_at: string } | undefined) => p && { sha256: p.sha256, saved_at: p.saved_at };
  const out = { count: await all<number>('records'), ist: pick(await all<{ sha256: string; saved_at: string } | undefined>('settings', 'pack:IST')), shards: (await (await caches.open('oa-shards')).keys()).map((r) => new URL(r.url).pathname) };
  d.close();
  return out;
});
const swReady = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });

test('download IST, go offline, reload, search', async ({ page, context }) => {
  await pick(page, IST);
  await expect(page.getByText('Verified').first()).toBeVisible();
  await swReady(page);
  const saved = await packs(page);
  expect(saved.count).toBeGreaterThan(40);
  expect(saved.shards).toHaveLength(1);
  await context.setOffline(true);
  await page.goto('./app/#/find');
  await page.reload();
  // Works on the sample data and on the live site's real data alike: every pack has toilets.
  await page.getByRole('searchbox').fill('toilets');
  await expect(page.getByTestId('results').getByText(/toilet/i).first()).toBeVisible();
  await page.getByRole('searchbox').fill('restroom');
  await expect(page.getByTestId('results').getByText(/toilet/i).first()).toBeVisible();
});

test('a login page answering for the manifest changes nothing', async ({ page }) => {
  await pick(page, IST);
  await expect(page.getByText('Verified').first()).toBeVisible();
  await swReady(page);
  const before = await packs(page);
  const portal = { status: 200, contentType: 'text/html', body: '<html><body>Welcome to Airport Wi-Fi. Please log in.</body></html>' };
  await page.route('**/data/**', (r) => r.fulfill(portal));
  await page.reload();
  await expect(page.getByText('Wi-Fi login page detected')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/pick'; });
  const box = page.getByRole('checkbox', { name: IST });
  await box.check();
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('login page answered instead')).toBeVisible();
  expect(await packs(page)).toEqual(before);
  await page.unroute('**/data/**');
  await page.goto('./app/#/find');
  await page.getByRole('searchbox').fill('toilets');
  await expect(page.getByTestId('results').getByText(/toilet/i).first()).toBeVisible();
});

test('a shard with the wrong bytes is refused and the old pack stays', async ({ page }) => {
  await pick(page, IST);
  await expect(page.getByText('Verified').first()).toBeVisible();
  await swReady(page);
  const before = await packs(page);
  await page.route('**/data/airports/IST.*.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"schema":"airport-pack/v1","meta":{"iata":"IST"},"records":{}}' }));
  await page.goto('./app/#/pick');
  await page.reload();
  await page.getByRole('checkbox', { name: IST }).check();
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('did not match its fingerprint')).toBeVisible();
  expect(await packs(page)).toEqual(before);
});

test('a changed pack can be updated, and an airport removed, from Your data', async ({ page }) => {
  await pick(page, IST);
  await expect(page.getByText('Verified').first()).toBeVisible();
  await swReady(page);
  const before = await packs(page);
  // Pretend the published data moved on: the saved fingerprint no longer matches the manifest.
  await page.evaluate(async () => {
    const d = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open('offline-airport'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const t = d.transaction('settings', 'readwrite');
    const st = t.objectStore('settings');
    const p = await new Promise<{ sha256: string }>((res) => { const q = st.get('pack:IST'); q.onsuccess = () => res(q.result); });
    st.put({ ...p, sha256: '0'.repeat(64) }, 'pack:IST');
    await new Promise((res) => { t.oncomplete = res; });
    d.close();
  });
  await page.goto('./app/#/data');
  await page.reload();
  await page.getByRole('button', { name: /^Update .stanbul Airport$/ }).click();
  await expect(page.getByText('IST updated.')).toBeVisible();
  expect((await packs(page)).ist?.sha256).toBe(before.ist?.sha256);
  await page.getByRole('button', { name: /^Remove .stanbul Airport$/ }).click();
  await page.getByRole('button', { name: 'Remove IST' }).click();
  await expect(page.getByText('IST removed. Your edits stay.')).toBeVisible();
  expect((await packs(page)).ist).toBeUndefined();
});
