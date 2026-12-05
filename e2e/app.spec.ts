import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Smoke-Test: Die App lädt, eine kleine CR-Datei geht durch Parser → Worker →
// Karte, und nichts wirft uncaught im Konsolen-Log.
test('lädt eine CR-Datei und rendert die Karte', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('portolan · Eressea-Kartenansicht');
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(page.locator('#forget')).toBeDisabled();
  // Lucide hat die <i data-lucide>-Platzhalter in SVGs getauscht.
  await expect(page.locator('#topbar svg.lucide').first()).toBeVisible();
  expect(
    await page.locator('i[data-lucide]').count(),
    'Platzhalter übrig',
  ).toBe(0);

  // tiny.cr über den Datei-Picker laden (derselbe Pfad wie der Drop).
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));

  // Nach dem Parsen: Status nennt Regionen, „Karte verwerfen" wird aktiviert.
  await expect(page.locator('#status')).toContainText('Regionen', {
    timeout: 15_000,
  });
  await expect(page.locator('#forget')).toBeEnabled();

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('verwirft die Karte wieder', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#forget').click();
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(page.locator('#forget')).toBeDisabled();
});
