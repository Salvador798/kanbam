import { expect, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

async function openFirstCard(page: Page): Promise<string> {
  await page.goto('/#/tablero');
  const card = page.locator('.task-card').first();
  const title = (await card.locator('.task-title').textContent()) ?? '';
  await card.locator('[data-action="open-detail"]').click();
  await expect(page.locator('dialog.task-detail[open]')).toBeVisible();
  return title.trim();
}

test('a comment added in the detail survives a reload', async ({ page }) => {
  const title = await openFirstCard(page);
  const detail = page.locator('dialog.task-detail');
  await detail.getByLabel('Nuevo comentario (admite Markdown)').fill('Comentario **persistente**');
  await detail.getByRole('button', { name: 'Comentar' }).click();
  await expect(detail.locator('[data-role="comment"] strong')).toHaveText('persistente');

  await page.waitForTimeout(300);
  await page.reload();
  await page.locator('.task-card', { hasText: title }).first().locator('[data-action="open-detail"]').click();
  await expect(page.locator('dialog.task-detail [data-role="comment"]')).toContainText('persistente');
});

test('a blocked card shows "Bloqueada" on the board', async ({ page }) => {
  const title = await openFirstCard(page);
  const detail = page.locator('dialog.task-detail');
  await detail.getByRole('button', { name: 'Marcar como bloqueada' }).click();
  await detail.getByRole('button', { name: 'Bloquear', exact: true }).click();
  await expect(detail.locator('[data-role="block-error"]')).toBeVisible();
  await detail.getByLabel('Motivo del bloqueo (obligatorio)').fill('Esperando revisión');
  await detail.getByRole('button', { name: 'Bloquear', exact: true }).click();
  await detail.getByRole('button', { name: 'Cerrar detalle' }).click();

  const card = page.locator('.task-card', { hasText: title }).first();
  await expect(card.locator('.task-blocked')).toContainText('Bloqueada');
});

test('an archived card can be restored from the archive dialog', async ({ page }) => {
  const title = await openFirstCard(page);
  await page.locator('dialog.task-detail').getByRole('button', { name: 'Archivar tarjeta' }).click();
  await expect(page.locator('.task-card', { hasText: title })).toHaveCount(0);

  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('menuitem', { name: 'Tarjetas archivadas' }).click();
  const archive = page.locator('dialog.archive-dialog');
  await expect(archive.locator('[data-role="archived-item"]', { hasText: title })).toBeVisible();
  await archive.getByRole('button', { name: `Restaurar tarjeta: ${title}` }).click();
  await archive.getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.locator('.task-card', { hasText: title }).first()).toBeVisible();
});
