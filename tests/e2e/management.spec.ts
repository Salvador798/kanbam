import { expect, test } from './fixtures.ts';

test('creates a board and switches back to the first one', async ({ page }) => {
  await page.goto('/#/tablero');
  const trigger = page.locator('[data-role="board-trigger"]');
  const firstName = ((await trigger.textContent()) ?? '').trim();

  await trigger.click();
  await page.getByLabel('Nuevo tablero').fill('Proyecto E2E');
  await page.getByRole('button', { name: 'Crear', exact: true }).click();
  await expect(trigger).toContainText('Proyecto E2E');

  await trigger.click();
  await page.locator('.board-item', { hasText: firstName }).first().click();
  await expect(trigger).toContainText(firstName);
});

test('adds a column and renames it', async ({ page }) => {
  await page.goto('/#/tablero');
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('menuitem', { name: 'Columnas', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Columnas' });
  await dialog.getByPlaceholder('Nueva columna').fill('QA');
  await dialog.getByRole('button', { name: 'Añadir columna' }).click();
  await expect(page.getByRole('heading', { name: 'QA', level: 2 })).toBeVisible();

  const title = dialog.getByLabel('Nombre de la columna QA');
  await title.fill('Pruebas');
  await title.press('Enter');
  await expect(page.getByRole('heading', { name: 'Pruebas', level: 2 })).toBeVisible();
});

test('adds a label and finds it in the filter', async ({ page }) => {
  await page.goto('/#/tablero');
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('menuitem', { name: 'Etiquetas', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Etiquetas' });
  await dialog.getByPlaceholder('Nueva etiqueta').fill('Investigación');
  await dialog.locator('form[data-role="new-label-form"]').getByLabel('Turquesa').check();
  await dialog.getByRole('button', { name: 'Añadir etiqueta' }).click();
  await expect(dialog.locator('.label-chip', { hasText: 'Investigación' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cerrar' }).click();

  await page.getByRole('button', { name: /Filtros/ }).click();
  await expect(
    page.getByLabel('Filtrar por etiqueta').locator('option', { hasText: 'Investigación' }),
  ).toHaveCount(1);
});
