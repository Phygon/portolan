import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

test('React-Browse-Pan: grabbing-Cursor während und nach dem Ziehen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({
    timeout: 15_000,
  });

  const cursorOf = async (): Promise<string> =>
    page.locator('#map').evaluate((element) => element.style.cursor);
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Browse-Modus: erst die 2-px-Schwelle bestätigt den Pan, Loslassen
  // stellt den Default-Cursor wieder her.
  await expect.poll(cursorOf).toBe('');
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 30, cy + 20, { steps: 4 });
  await expect.poll(cursorOf).toBe('grabbing');
  await page.mouse.up();
  await expect.poll(cursorOf).toBe('');

  expect(errors).toEqual([]);
});
