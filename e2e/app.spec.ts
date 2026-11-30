import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const V2_BOARD = readFileSync(new URL('../tests/fixtures/v2/persisted-tagged.json', import.meta.url), 'utf8');

test('the app loads the seeded demo board', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Kanbam/i);
  await expect(page.getByRole('heading', { name: 'Por hacer', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Completado', level: 2 })).toBeVisible();
  await expect(page.locator('.task-card').first()).toBeVisible();
  expect(await page.locator('section.column').count()).toBe(4);
});

test('a created card survives a reload through IndexedDB', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Nueva tarjeta' }).click();
  await page.locator('#task-title-input').fill('Tarjeta persistida');
  await page.locator('#task-tag-input').fill('Urgente');
  await page.getByRole('button', { name: 'Crear tarjeta' }).click();
  await expect(page.locator('.task-card', { hasText: 'Tarjeta persistida' })).toBeVisible();

  // write-behind: give the queue a moment, then reload
  await page.waitForTimeout(300);
  await page.reload();

  const card = page.locator('.task-card', { hasText: 'Tarjeta persistida' });
  await expect(card).toBeVisible();
  await expect(card.locator('.label-chip', { hasText: 'Urgente' })).toBeVisible();
});

test('a pre-seeded v2 localStorage board is migrated and its cards are shown', async ({ page }) => {
  await page.addInitScript((raw) => {
    if (!window.localStorage.getItem('kanbam:board')) window.localStorage.setItem('kanbam:board', raw);
  }, V2_BOARD);
  await page.goto('/');

  await expect(page.locator('.task-card', { hasText: 'Alpha' })).toBeVisible();
  const kept = await page.evaluate(() => window.localStorage.getItem('kanbam:board') !== null);
  expect(kept).toBe(true);
});

test('Alt+ArrowRight moves the focused card to the next column', async ({ page }) => {
  await page.goto('/');
  const todo = page.locator('section.column').first();
  const card = todo.locator('.task-card').first();
  const title = (await card.locator('.task-title').textContent()) ?? '';
  await card.focus();
  await page.keyboard.press('Alt+ArrowRight');

  const second = page.locator('section.column').nth(1);
  await expect(second.locator('.task-card', { hasText: title })).toBeVisible();
  await expect(todo.locator('.task-card', { hasText: title })).toHaveCount(0);
});
