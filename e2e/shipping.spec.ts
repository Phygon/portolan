import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

test('React-Schifffahrts-Overlays: Hover nennt Hafen, Leuchtturm und Konvoi', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/shipping.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({
    timeout: 15_000,
  });

  const center = async (): Promise<{ x: number; y: number }> => {
    const box = await page.locator('#map').boundingBox();
    if (!box) throw new Error('Karte hat keine Bounding Box');
    return {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    };
  };

  // Bauhafen (2,1): Hafen im Bau und wirksamer Leuchtturm der Größe 100.
  await page.locator('#routeinput').fill('/Bauhafen');
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Bauhafen', {
    timeout: 5_000,
  });
  await page.waitForTimeout(600); // der Flug animiert etwa 320 ms
  const harborCenter = await center();
  await page.mouse.move(harborCenter.x, harborCenter.y);
  await expect(page.locator('#status')).toContainText(
    'Hafen im Bau (Größe 12)',
    { timeout: 5_000 },
  );
  await expect(page.locator('#status')).toContainText(
    'Leuchtturm (Größe 100, Radius 3)',
  );

  // Karavellestrom (3,0): ein Konvoi über siebzig Schiffe.
  await page.locator('#routeinput').fill('/Karavellestrom');
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  await page.locator('#routeinput').press('Shift+Enter');
  await page.waitForTimeout(600);
  const shipCenter = await center();
  await page.mouse.move(shipCenter.x, shipCenter.y);
  await expect(page.locator('#status')).toContainText('Karavelle ×77');

  expect(errors).toEqual([]);
});
