import { expect, test } from './fixtures.ts';

// a phone: container width under 600px, touch input
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.describe('phone layout', () => {
  test('shows the column tabs and nothing scrolls the page sideways', async ({ page }) => {
    const tabs = page.getByRole('navigation', { name: 'Columnas' });
    await expect(tabs).toBeVisible();
    await expect(tabs.getByRole('link')).toHaveCount(4);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('tapping the Completado tab brings that column into view', async ({ page }) => {
    const tabs = page.getByRole('navigation', { name: 'Columnas' });
    const done = page.locator('.column', { has: page.getByRole('heading', { name: 'Completado' }) });
    await expect(done).not.toBeInViewport({ ratio: 0.6 });
    await tabs.getByRole('link', { name: /Completado/ }).tap();
    await expect(done).toBeInViewport({ ratio: 0.9 });
    await expect(tabs.getByRole('link', { name: /Completado/ })).toHaveAttribute('aria-current', 'true');
    // the hash router must not have been touched
    expect(new URL(page.url()).hash).toBe('#/tablero');
  });
});
