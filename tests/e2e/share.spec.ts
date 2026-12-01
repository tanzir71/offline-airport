import { readFileSync, writeFileSync } from 'node:fs';
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import sharp from 'sharp';

/* Two browser profiles, no server between them. */
const baseURL = () => test.info().project.use.baseURL!;
const swReady = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
async function profile(browser: Browser, pack: string | null): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ baseURL: baseURL(), viewport: { width: 390, height: 844 }, acceptDownloads: true, permissions: ['camera'] });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./app/#/pick');
  if (pack) {
    await page.getByRole('checkbox', { name: pack }).check();
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    await expect(page.getByText('Verified').first()).toBeVisible();
  }
  await swReady(page);
  return { ctx, page, errors };
}
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, `#/${h}`);
const idb = (page: Page) => page.evaluate(async () => {
  const d = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open('offline-airport'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (s: string) => new Promise<unknown[]>((res) => { const q = d.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); });
  const out = { records: (await all('records')).length, overlay: await all('overlay'), outbox: await all('outbox'), trips: await all('trips'), settings: JSON.stringify(await all('settings')) };
  d.close();
  return out;
});
async function addWifi(page: Page, o: { name: string; password?: string; customer?: string }): Promise<void> {
  await hash(page, 'share/add');
  await page.getByLabel('Network name, exact spelling').fill(o.name);
  if (o.password) await page.locator('input[type=password]').fill(o.password);
  await page.getByLabel('Level').selectOption('L3');
  await page.getByLabel('Near').fill('Gate F4');
  if (o.customer) {
    await page.getByRole('radio', { name: /Given to me as a customer/ }).click();
    await page.getByLabel('How do customers get it?').fill(o.customer);
  }
  await page.getByRole('button', { name: 'Save to outbox' }).click();
}

test('a backup round-trips between two profiles, offline', async ({ browser }) => {
  const a = await profile(browser, 'Istanbul Airport');
  const b = await profile(browser, null);
  await a.ctx.setOffline(true);
  await b.ctx.setOffline(true);

  await addWifi(a.page, { name: 'Kahve Durağı Guest', password: 'sample-pass' });
  await expect(a.page.getByText('Signed', { exact: true })).toBeVisible();
  await hash(a.page, 'trip/new?iata=IST');
  await a.page.getByLabel(/date/i).first().fill('2026-12-14');
  await a.page.getByLabel(/time/i).first().fill('23:40');
  await a.page.getByRole('button', { name: /Save/ }).click();
  await expect(a.page).not.toHaveURL(/new[?]iata/);
  await hash(a.page, 'place/IST:prayer_room:multifaith-arrivals');
  await a.page.getByRole('button', { name: 'Still right' }).click();
  await expect(a.page.getByText('Thanks. Saved')).toBeVisible();
  const before = await idb(a.page);
  expect(before.trips).toHaveLength(1);
  expect(before.overlay).toHaveLength(2);
  expect(before.outbox).toHaveLength(2);

  await hash(a.page, 'data');
  const [file] = await Promise.all([a.page.waitForEvent('download'), a.page.getByText('Export offline pack').click()]);
  const path = test.info().outputPath('backup.json');
  await file.saveAs(path);
  const text = readFileSync(path, 'utf8');
  expect(text).not.toContain('github_pat');
  expect(text).not.toContain('privateKey');

  await b.page.reload();
  await hash(b.page, 'data/import');
  await b.page.getByLabel('Backup file').setInputFiles(path);
  await expect(b.page.getByText('IST · Istanbul Airport')).toBeVisible();
  await b.page.getByRole('button', { name: /^Import \d+ items/ }).click();
  await expect(b.page.getByText(/^Imported \d+ items/)).toBeVisible();
  const after = await idb(b.page);
  expect(after.records).toBe(before.records);
  expect(after.trips).toEqual(before.trips);
  expect(after.overlay).toEqual(before.overlay);
  expect(after.outbox).toEqual(before.outbox);

  // The imported pack survives an offline restart and can be searched.
  await b.page.goto('./app/#/find');
  await b.page.reload();
  await b.page.getByRole('searchbox').fill('water');
  await expect(b.page.getByTestId('results').getByText('Drinking water', { exact: true })).toBeVisible();

  // A second import of the same file finds nothing to do.
  await hash(b.page, 'data/import');
  await b.page.getByLabel('Backup file').setInputFiles(path);
  await expect(b.page.getByText('Everything in this file is already on this phone.')).toBeVisible();

  // Where both sides differ, "keep mine" is the default and "take theirs" is per field.
  const j = JSON.parse(text) as { trips: { time: string; address?: string }[] };
  j.trips[0]!.time = '21:15';
  j.trips[0]!.address = 'Moda Caddesi 120';
  writeFileSync(path, JSON.stringify(j));
  await b.page.getByLabel('Backup file').setInputFiles(path);
  await expect(b.page.getByText('2 differences')).toBeVisible();
  await b.page.getByRole('group', { name: 'IST · address' }).getByRole('button', { name: 'Add', exact: true }).or(b.page.getByRole('group', { name: 'IST · address' }).getByRole('button', { name: 'Take theirs' })).click();
  await b.page.getByRole('button', { name: 'Import 1 item' }).click();
  await expect(b.page.getByText('Imported 1 item.')).toBeVisible();
  expect((await idb(b.page)).trips[0]).toMatchObject({ time: '23:40', address: 'Moda Caddesi 120' });

  // A changed byte inside a pack refuses the whole file.
  writeFileSync(path, text.replace('Drinking water', 'Drinking watex'));
  await hash(b.page, 'data/import');
  await b.page.getByLabel('Backup file').setInputFiles(path);
  await expect(b.page.getByRole('alert')).toContainText('fingerprint');
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('a link and a QR code carry discoveries to a second profile, offline', async ({ browser }) => {
  const a = await profile(browser, 'Istanbul Airport');
  await a.ctx.setOffline(true);
  await addWifi(a.page, { name: 'Kahve Durağı Guest', password: 'sample-pass' });
  await expect(a.page.getByText('Signed', { exact: true })).toBeVisible();
  await hash(a.page, 'share/friend?tab=found');
  const code = a.page.getByRole('img', { name: 'Code with your discoveries' });
  await expect(code).toBeVisible();

  // Film the code: the second profile sees it through a fake camera.
  const svg = await code.evaluate((e) => ({ xml: new XMLSerializer().serializeToString(e), n: (e as SVGSVGElement).viewBox.baseVal.width }));
  const size = svg.n * Math.floor(860 / svg.n);
  const drawn = await sharp(Buffer.from(svg.xml.replace('<svg ', `<svg width="${size}" height="${size}" `))).flatten({ background: '#fff' }).png().toBuffer();
  const frame = await sharp({ create: { width: 1280, height: 960, channels: 3, background: '#ffffff' } }).composite([{ input: drawn }]).blur(0.6).jpeg({ quality: 90 }).toBuffer();
  const video = test.info().outputPath('qr.mjpeg');
  writeFileSync(video, Buffer.concat(Array(30).fill(frame)));
  const cam = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
  const b = await profile(cam, 'Istanbul Airport');
  await b.ctx.setOffline(true);
  await hash(b.page, 'import');
  await b.page.getByRole('button', { name: 'Scan their code' }).click();
  await expect(b.page.getByText('One discovery from a friend')).toBeVisible({ timeout: 25_000 });
  await expect(b.page.getByText('Signature matches')).toBeVisible();
  await b.page.getByRole('button', { name: 'Add 1 to this phone' }).click();
  await expect(b.page.getByRole('heading', { name: 'Kahve Durağı Guest' })).toBeVisible();
  const got = await idb(b.page);
  expect(got.overlay[0]).toMatchObject({ source: 'friend', record_id: 'IST:wifi_network:kahve-duragi-guest' });
  expect(got.outbox).toHaveLength(0);
  await cam.close();

  // The same discovery as a link, opened cold in a third profile.
  const url = await a.page.evaluate(async () => {
    let copied = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { copied = t; } } });
    [...document.querySelectorAll('button')].find((x) => x.textContent === 'Copy link')!.click();
    await new Promise((r) => setTimeout(r, 100));
    return copied;
  });
  expect(url).toMatch(/\/app\/#d=[A-Za-z0-9_-]+$/);
  const c = await profile(browser, 'Istanbul Airport');
  await c.ctx.setOffline(true);
  await c.page.goto(`./app/${url.slice(url.indexOf('#'))}`);
  await expect(c.page.getByText('Signature matches')).toBeVisible();
  await c.page.getByRole('button', { name: 'Add 1 to this phone' }).click();
  await expect(c.page.getByRole('heading', { name: 'Kahve Durağı Guest' })).toBeVisible();
  // Opening it twice adds nothing.
  await c.page.goto(`./app/${url.slice(url.indexOf('#'))}`);
  await expect(c.page.getByText('Already on this phone')).toBeVisible();
  // A link edited on the way is refused.
  await hash(c.page, 'import');
  await c.page.getByLabel('Or paste the link').fill(url.slice(0, -6));
  await c.page.getByRole('button', { name: 'Open link' }).click();
  await expect(c.page.getByRole('alert')).toBeVisible();
  expect([...a.errors, ...b.errors, ...c.errors]).toEqual([]);
});

test('a customer password is never written anywhere', async ({ browser }) => {
  const a = await profile(browser, 'Istanbul Airport');
  await addWifi(a.page, { name: 'Lounge Guest', password: 'receipt-secret-42', customer: 'Printed on the receipt' });
  await expect(a.page.getByText('Lounge Guest')).toBeVisible();
  expect(JSON.stringify(await idb(a.page))).not.toContain('receipt-secret-42');
  await addWifi(a.page, { name: 'Staff-WiFi', password: 'x' });
  await expect(a.page.getByRole('alert')).toContainText('never stored or shared');
  expect(JSON.stringify(await idb(a.page))).not.toContain('Staff-WiFi');
});

test('an agent change set is reviewed and applied', async ({ browser }) => {
  const a = await profile(browser, 'Istanbul Airport');
  const ev = (quote: string | null, snippet: string, url = 'https://www.istairport.com/en/') => ({ url, archived_url: null, retrieved_at: new Date().toISOString(), quote, snippet, method: 'official_site', verifier: { kind: 'agent', name: 'claude-code' } });
  const answer = JSON.stringify({ schema: 'changeset/v1', airport: 'IST', created: new Date().toISOString(), author: { kind: 'agent', name: 'claude-code' }, ops: [
    { op: 'set', record_id: 'IST:metro:m11', field: 'last_departure', value: '01:10', evidence: ev('Last train 01:10', 'Timetable. Last train 01:10.') },
    { op: 'set_lifecycle', record_id: 'IST:currency_exchange:arrivals', value: 'closed', evidence: ev('The arrivals exchange desk is closed', 'Notice: The arrivals exchange desk is closed.') },
    { op: 'set', record_id: 'IST:prayer_room:multifaith-arrivals', field: 'step_free', value: 'L2', evidence: ev(null, '') },
    { op: 'set', record_id: 'IST:metro:m11', field: 'fare', value: 'Free', evidence: ev('The metro is free', 'The fare is 100 TRY.') },
  ] });
  await hash(a.page, 'data/agent?iata=IST');
  await a.page.getByRole('button', { name: 'Paste the agent’s answer' }).click();
  await a.page.getByLabel('The agent’s answer').fill(`Here it is:\n\`\`\`json\n${answer}\n\`\`\``);
  await a.page.getByRole('button', { name: 'Review changes' }).click();
  await expect(a.page.getByText('claude-code · 4 proposed')).toBeVisible();
  await expect(a.page.getByText('E_EVIDENCE_MISSING_QUOTE')).toBeVisible();
  await expect(a.page.getByText('E_QUOTE_NOT_IN_SOURCE')).toBeVisible();

  // The same review at desktop width.
  await a.page.setViewportSize({ width: 1440, height: 900 });
  await expect(a.page.getByRole('heading', { name: /Review agent changes/ })).toBeVisible();
  await a.page.getByRole('button', { name: /exchange · lifecycle: take theirs/ }).click();
  await expect(a.page.getByRole('button', { name: 'Apply 1 change' })).toBeVisible();
  await a.page.getByRole('button', { name: /exchange · lifecycle: keep mine/ }).click();
  await a.page.getByRole('button', { name: 'Apply 2 changes' }).click();
  await expect(a.page.getByText('Applied 2 changes')).toBeVisible();
  await hash(a.page, 'place/IST:metro:m11');
  await expect(a.page.getByRole('complementary', { name: 'Details' }).getByText('01:10').first()).toBeVisible();
  await a.page.setViewportSize({ width: 390, height: 844 });
  await hash(a.page, 'data/edits');
  await expect(a.page.getByText('2 local edits').first()).toBeVisible();
  await a.page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(a.page.getByText('1 local edit').first()).toBeVisible();
  expect(a.errors).toEqual([]);
});

test('fork sync writes one file with its sha, and the token can be erased', async ({ browser }) => {
  const a = await profile(browser, 'Istanbul Airport');
  const seen: { method: string; url: string; body: { content?: string; sha?: string } | null }[] = [];
  let stored: { content: string; sha: string } | null = null;
  // Stands in for GitHub: the real API is never called from a test.
  await a.ctx.route('https://api.github.com/**', async (r) => {
    const q = r.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const body = q.postDataJSON() as { content?: string; sha?: string } | null;
    seen.push({ method: q.method(), url: q.url(), body });
    if (q.method() === 'PUT') {
      if (stored && body!.sha !== stored.sha) return r.fulfill({ status: 409, headers: cors, json: {} });
      stored = { content: body!.content!, sha: `sha${seen.length}` };
      return r.fulfill({ status: 200, headers: cors, json: { content: { sha: stored.sha } } });
    }
    if (q.url().endsWith('/contents/')) return r.fulfill({ status: 200, headers: cors, json: [] });
    return stored ? r.fulfill({ status: 200, headers: cors, json: stored }) : r.fulfill({ status: 404, headers: cors, json: {} });
  });
  await hash(a.page, 'place/IST:prayer_room:multifaith-arrivals');
  await a.page.getByRole('button', { name: 'Still right' }).click();
  await hash(a.page, 'data/fork');
  await a.page.getByLabel('Repository').fill('you/offline-airport');
  await a.page.getByLabel('Token').fill('github_pat_sample_for_test');
  await a.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(a.page.getByText(/Connected · last commit/)).toBeVisible();
  expect(seen.map((s) => `${s.method} ${new URL(s.url).pathname}`)).toEqual(['GET /repos/you/offline-airport/contents/', 'GET /repos/you/offline-airport/contents/edits/this-phone.json', 'PUT /repos/you/offline-airport/contents/edits/this-phone.json']);
  const file = JSON.parse(Buffer.from(seen[2]!.body!.content!, 'base64').toString('utf8')) as { schema: string; changesets: { ops: unknown[] }[]; discoveries: unknown[] };
  expect(file.schema).toBe('oa-edits/v1');
  expect(file.changesets[0]!.ops).toHaveLength(1);
  expect(file.discoveries).toHaveLength(1);
  // Nothing changed: no second commit. Something changed: the known sha goes with it.
  await a.page.getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(() => seen.length).toBe(5);
  expect(seen.filter((s) => s.method === 'PUT')).toHaveLength(1);
  await hash(a.page, 'place/IST:metro:m11');
  await a.page.getByRole('button', { name: 'Still right' }).click();
  await hash(a.page, 'data/fork');
  await a.page.getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(() => seen.filter((s) => s.method === 'PUT').length).toBe(2);
  expect(seen.filter((s) => s.method === 'PUT')[1]!.body!.sha).toBe('sha3');
  // The token is stored for later syncs, left out of backups, and erased on request.
  expect((await idb(a.page)).settings).toContain('github_pat_sample_for_test');
  await a.page.getByRole('button', { name: 'Erase token' }).click();
  await expect(a.page.getByText('Token erased from this phone.')).toBeVisible();
  expect((await idb(a.page)).settings).not.toContain('github_pat_sample_for_test');
  expect(a.errors).toEqual([]);
});
