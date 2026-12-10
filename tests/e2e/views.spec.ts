import { expect, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

async function chooseView(page: Page, name: 'Tablero' | 'Lista' | 'Calendario'): Promise<void> {
  await page.getByRole('radio', { name }).click();
  await expect(page.getByRole('radio', { name })).toBeChecked();
}

test('list view sorts by priority', async ({ page }) => {
  await page.goto('/#/tablero');
  await chooseView(page, 'Lista');
  const table = page.getByRole('table');
  await expect(table).toBeVisible();

  await table.getByRole('button', { name: 'Prioridad' }).click();
  await expect(table.locator('th[data-sort-key="priority"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(table.locator('tbody tr').first().locator('td[data-label="Prioridad"]')).toHaveText('Alta');

  await table.getByRole('button', { name: 'Prioridad' }).click();
  await expect(table.locator('th[data-sort-key="priority"]')).toHaveAttribute('aria-sort', 'ascending');
  await expect(table.locator('tbody tr').first().locator('td[data-label="Prioridad"]')).toHaveText('Baja');
});

test('calendar shows a dated card on its due day', async ({ page }) => {
  await page.goto('/#/tablero');
  await chooseView(page, 'Lista');
  const row = page.locator('tbody tr', { has: page.locator('td[data-status]') }).first();
  const title = ((await row.locator('[data-action="open-detail"]').textContent()) ?? '').trim();
  expect(title).not.toBe('');

  await chooseView(page, 'Calendario');
  const chip = page.locator('.cal-cell [data-action="open-detail"]', { hasText: title }).first();
  for (const step of ['next-month', 'prev-month', 'prev-month']) {
    if (await chip.isVisible()) break;
    await page.locator(`[data-action="${step}"]`).click();
  }
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(page.locator('dialog.task-detail[open]')).toBeVisible();
});

test('Ctrl+K opens the palette and Enter on a card title opens its detail', async ({ page }) => {
  await page.goto('/#/tablero');
  const title = ((await page.locator('.task-card .task-title').first().textContent()) ?? '').trim();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: /paleta|comandos/i }).or(page.locator('dialog[open]').first());
  await expect(palette).toBeVisible();
  await page.getByRole('combobox').fill(title);
  await page.keyboard.press('Enter');
  const detail = page.locator('dialog.task-detail[open]');
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { level: 2 })).toHaveText(title);
});

test('the chosen view persists after a reload', async ({ page }) => {
  await page.goto('/#/tablero');
  await chooseView(page, 'Lista');
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Lista' })).toBeChecked();
  await expect(page.getByRole('table')).toBeVisible();
});
