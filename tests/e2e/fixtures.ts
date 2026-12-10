import { expect, test as base } from '@playwright/test';

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

/**
 * The app requires a Supabase account, so every e2e test needs real credentials:
 * the suite is skipped unless E2E_EMAIL and E2E_PASSWORD are set (use a dedicated test account,
 * its boards are modified by the tests), and each test signs in first.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    base.skip(
      EMAIL === undefined || EMAIL === '' || PASSWORD === undefined || PASSWORD === '',
      'Set E2E_EMAIL and E2E_PASSWORD (a Supabase test account) to run the e2e suite.',
    );
    await page.goto('/#/login');
    await page.getByLabel('Correo electrónico').fill(EMAIL ?? '');
    await page.getByLabel('Contraseña').fill(PASSWORD ?? '');
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    // a plain sign-in lands on the home dashboard
    await page.locator('.home').first().waitFor();
    await use(page);
  },
});

export { expect };
