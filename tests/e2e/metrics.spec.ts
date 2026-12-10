import { expect, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

async function openMetrics(page: Page): Promise<void> {
  await page.getByRole('radio', { name: 'Métricas' }).click();
  await expect(page.getByRole('radio', { name: 'Métricas' })).toBeChecked();
  await expect(page.locator('figure.chart')).toHaveCount(4);
}

const completed = async (page: Page): Promise<number> =>
  Number((await page.locator('[data-kpi="completed"] .kpi-value').textContent()) ?? '0');

test('metrics view shows the KPI tiles and the four charts', async ({ page }) => {
  await page.goto('/#/tablero');
  await openMetrics(page);
  for (const label of ['Terminadas', 'Tiempo de ciclo mediano', 'Terminadas por semana (últimas 4)', 'Trabajo en curso', 'Bloqueadas']) {
    await expect(page.locator('.kpi-label').getByText(label, { exact: true })).toBeVisible();
  }
  for (const title of ['Flujo acumulado', 'Rendimiento semanal', 'Tiempo de ciclo', 'Antigüedad del trabajo en curso']) {
    await expect(page.locator('figcaption', { hasText: title })).toBeVisible();
  }
  await expect(page.getByRole('region', { name: 'Acciones de selección' })).toBeHidden();
});

test('completing a card on the board increases Terminadas', async ({ page }) => {
  await page.goto('/#/tablero');
  await openMetrics(page);
  const before = await completed(page);

  await page.getByRole('radio', { name: 'Tablero' }).click();
  const todo = page.locator('.column', { has: page.getByRole('heading', { name: 'Por hacer', level: 2 }) });
  const card = todo.locator('.task-card').first();
  await card.hover();
  await card.locator('input[type="checkbox"]').check({ force: true });
  const bar = page.getByRole('region', { name: 'Acciones de selección' });
  await bar.getByLabel('Mover a columna').selectOption({ label: 'Completado' });
  await bar.getByRole('button', { name: 'Aplicar', exact: true }).click();

  await openMetrics(page);
  await expect.poll(() => completed(page)).toBe(before + 1);
});

test('"Ver datos" on the throughput chart shows a table', async ({ page }) => {
  await page.goto('/#/tablero');
  await openMetrics(page);
  const throughput = page.locator('figure.chart', { hasText: 'Rendimiento semanal' });
  await throughput.getByRole('button', { name: 'Ver datos' }).click();
  await expect(throughput.getByRole('table')).toBeVisible();
});
