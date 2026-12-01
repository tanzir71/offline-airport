import { expect, test } from '@playwright/test';

test('landing page: clean console, real numbers, no sideways scroll, opens the app', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1, name: 'Land with answers, not a signal.' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // Names what sticks out, so that a failure says where to look.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth ? [] : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right - innerWidth)}px ${getComputedStyle(e).position} ${(e.textContent ?? '').trim().slice(0, 40)}`)), `sticks out at ${width}`).toEqual([]);
  }
  const text = await page.locator('body').innerText();
  expect(text).not.toContain('{{');
  expect(text).toMatch(/5\s+sample airports in 5 countries/i);
  expect(text).toContain('All places, prices, times and quotes are sample data.');
  for (const who of ['Pedro Novales', 'Gilbert Ng', 'Valentin Lacoste', 'Luna Wang', 'Paul Green', 'JESHOOTS.COM', 'Clark Gu']) expect(text).toContain(who);
  const codes = await page.locator('.monitor tbody th').allInnerTexts();
  expect(codes.sort()).toEqual(['DEL', 'IST', 'LHR', 'PEK', 'SIN']);
  for (const href of await page.locator('a[href^="#"]').evaluateAll((l) => l.map((a) => a.getAttribute('href')!))) await expect(page.locator(href)).toHaveCount(1);
  expect((await page.request.get(await page.getByRole('link', { name: 'Stale queue' }).evaluate((a: HTMLAnchorElement) => a.href))).ok()).toBe(true);
  expect(errors).toEqual([]);
  // The landing page is not part of the installed app.
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await page.getByRole('link', { name: 'Open the app' }).first().click();
  await expect(page).toHaveURL(/\/app\//);
  await expect(page.getByRole('heading').first()).toBeVisible();
});
