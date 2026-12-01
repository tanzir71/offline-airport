import { expect, test, type Page } from '@playwright/test';

const ready = async (page: Page) => {
  await page.goto('./app/#/pick');
  await page.getByRole('checkbox', { name: 'Istanbul Airport' }).check();
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByText('Verified').first()).toBeVisible();
};

test('workspace: rows drive the detail pane, tabs and search work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./app/#/airport/IST');
  const pane = page.getByRole('complementary', { name: 'Details' });
  await expect(pane.getByRole('heading', { name: 'Multifaith prayer room' })).toBeVisible();
  await page.getByTestId('results').getByRole('link', { name: 'Official taxi rank' }).click();
  await expect(pane.getByRole('heading', { name: 'Official taxi rank' })).toBeVisible();
  await page.getByRole('link', { name: /^All places/ }).click();
  await page.getByRole('searchbox').fill('restroom');
  await expect(page.getByTestId('results').getByText('Toilets, step-free')).toBeVisible();
  await page.getByRole('link', { name: 'Türkiye essentials' }).click();
  await expect(page.getByText('112 police, ambulance, fire')).toBeVisible();
});

test('no sideways scroll between 320 and 1440', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  for (const width of [320, 390, 600, 768, 1023, 1024, 1180, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['welcome', 'pick', 'trips', 'trip/new?iata=IST', 'airport/IST', 'airport/IST/before', 'airport/IST/night', 'airport/IST/driver', 'find', 'place/IST:wifi_network:iga-wifi', 'share', 'share/add', 'data', 'data/agent?iata=IST', 'data/fork']) {
      await page.evaluate((p) => { location.hash = `#/${p}`; }, path);
      await page.waitForTimeout(40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});
