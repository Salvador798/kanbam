import { expect, test } from './fixtures.ts';

test('selects two cards, moves them with the bulk bar and undoes', async ({ page }) => {
  await page.goto('/#/tablero');
  const todo = page.locator('.column', { has: page.getByRole('heading', { name: 'Por hacer', level: 2 }) });
  const progress = page.locator('.column', { has: page.getByRole('heading', { name: 'En progreso', level: 2 }) });
  const before = await progress.locator('.task-card').count();

  const cards = todo.locator('.task-card');
  await cards.nth(0).hover();
  await cards.nth(0).locator('input[type="checkbox"]').check({ force: true });
  await cards.nth(1).locator('input[type="checkbox"]').check({ force: true });

  const bar = page.getByRole('region', { name: 'Acciones de selección' });
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('2 seleccionadas');

  await bar.getByLabel('Mover a columna').selectOption({ label: 'En progreso' });
  await bar.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(progress.locator('.task-card')).toHaveCount(before + 2);

  await page.locator('.toolbar [data-action="undo"]').click();
  await expect(progress.locator('.task-card')).toHaveCount(before);
});

test('Ctrl+A selects all visible cards and Escape clears them', async ({ page }) => {
  await page.goto('/#/tablero');
  await page.locator('.task-card').first().focus();
  await page.keyboard.press('Control+a');
  const total = await page.locator('.task-card').count();
  const bar = page.getByRole('region', { name: 'Acciones de selección' });
  await expect(bar).toContainText(`${total} seleccionadas`);
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
});
