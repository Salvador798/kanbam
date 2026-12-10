import { expect, test as base } from '@playwright/test';

/**
 * The app opens straight into the board: it silently signs every visitor in anonymously and seeds their own
 * workspace, so there is no account to configure. Each test gets a fresh browser context, hence its own board.
 *
 * Needs a build with VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY set (the web server runs `pnpm build`),
 * and "Allow anonymous sign-ins" enabled on that Supabase project.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.goto('/#/tablero');
    await page.locator('.board').first().waitFor();
    await use(page);
  },
});

export { expect };
