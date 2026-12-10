import { expect, test } from './fixtures.ts';

test('a deep link to #/metricas loads the metrics view', async ({ page }) => {
  await page.goto('/#/metricas');
  await expect(page.getByRole('radio', { name: 'Métricas' })).toBeChecked();
  await expect(page.locator('.metrics-view')).toBeVisible();
});

test('the back button returns to the previous view', async ({ page }) => {
  await page.goto('/#/tablero');
  await expect(page).toHaveURL(/#\/tablero$/);
  await page.getByRole('radio', { name: 'Lista' }).click();
  await expect(page).toHaveURL(/#\/lista$/);
  await expect(page.getByRole('table')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/#\/tablero$/);
  await expect(page.getByRole('radio', { name: 'Tablero' })).toBeChecked();
  await expect(page.locator('.board')).toBeVisible();

  await page.goForward();
  await expect(page.getByRole('radio', { name: 'Lista' })).toBeChecked();
});

test.describe('routes that are not a view', () => {
  for (const path of ['/#/nada', '/#/login', '/#/']) {
    test(`${path} lands on the board`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/#\/tablero$/);
      await expect(page.getByRole('radio', { name: 'Tablero' })).toBeChecked();
      await expect(page.locator('.board')).toBeVisible();
    });
  }
});
