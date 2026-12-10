// Captures the README screenshots from a running build of the app.
//
//   pnpm build && pnpm preview --port 4173      # in another terminal
//   pnpm screenshots                            # or: BASE_URL=http://localhost:5173 pnpm screenshots
//
// The app needs a configured Supabase project with anonymous sign-ins enabled: every visitor
// without a session lands on a seeded demo board. Images are written to assets/readme/.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4173';
const OUT_DIR = fileURLToPath(new URL('../assets/readme/', import.meta.url));
const THEME_KEY = 'kanbam:theme';

const SHOTS = [
  { file: 'board-dark.png', theme: 'dark', viewport: { width: 1440, height: 900 } },
  { file: 'board-light.png', theme: 'light', viewport: { width: 1440, height: 900 } },
  { file: 'board-mobile.png', theme: 'dark', viewport: { width: 390, height: 844 }, mobile: true },
];

async function capture(browser, shot) {
  const context = await browser.newContext({
    viewport: shot.viewport,
    deviceScaleFactor: shot.mobile ? 2 : 1,
    isMobile: shot.mobile === true,
    hasTouch: shot.mobile === true,
    colorScheme: shot.theme,
    reducedMotion: 'reduce',
  });
  try {
    await context.addInitScript(
      ([key, theme]) => window.localStorage.setItem(key, theme),
      [THEME_KEY, shot.theme],
    );
    const page = await context.newPage();
    await page.goto(BASE_URL);
    // A fresh visitor is signed in anonymously and lands on the seeded demo board.
    await page.locator('main.board .task-card').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.screenshot({ path: `${OUT_DIR}${shot.file}` });
    console.log(`saved assets/readme/${shot.file}`);
  } finally {
    await context.close();
  }
}

await mkdir(OUT_DIR, { recursive: true });
const browser = await chromium.launch();
try {
  for (const shot of SHOTS) {
    await capture(browser, shot);
  }
} finally {
  await browser.close();
}
