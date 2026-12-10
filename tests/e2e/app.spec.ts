import { expect, test } from './fixtures.ts';

test('the app loads the seeded demo board', async ({ page }) => {
  await page.goto('/#/tablero');
  await expect(page).toHaveTitle(/Kanbam/i);
  await expect(page.getByRole('heading', { name: 'Por hacer', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Completado', level: 2 })).toBeVisible();
  await expect(page.locator('.task-card').first()).toBeVisible();
  expect(await page.locator('section.column').count()).toBe(4);
});

test('Alt+ArrowRight moves the focused card to the next column', async ({ page }) => {
  await page.goto('/#/tablero');
  const todo = page.locator('section.column').first();
  const card = todo.locator('.task-card').first();
  const title = (await card.locator('.task-title').textContent()) ?? '';
  await card.focus();
  await page.keyboard.press('Alt+ArrowRight');

  const second = page.locator('section.column').nth(1);
  await expect(second.locator('.task-card', { hasText: title })).toBeVisible();
  await expect(todo.locator('.task-card', { hasText: title })).toHaveCount(0);
});
