import { expect, test } from './fixtures.ts';

const WIDTHS = [720, 800, 900, 1024, 1150, 1280];

for (const width of WIDTHS) {
  test(`header does not overlap or overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/tablero');
    const switcher = page.locator('.board-switcher');
    const search = page.locator('.search-input');
    await expect(switcher).toBeVisible();
    const a = await switcher.boundingBox();
    const b = await search.boundingBox();
    if (a === null || b === null) throw new Error('missing bounding boxes');
    const intersects = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(intersects).toBe(false);
    expect(b.width).toBeGreaterThanOrEqual(160);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
