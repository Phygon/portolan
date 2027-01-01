import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

interface StoredViewport {
  offsetX: number;
  offsetY: number;
  scale: number;
}

async function readViewport(page: Page): Promise<StoredViewport | null> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('portolan.session.v1');
    if (!raw) return null;
    const { offsetX, offsetY, scale } = JSON.parse(
      raw,
    ) as Partial<StoredViewport>;
    if (
      typeof offsetX !== 'number' ||
      typeof offsetY !== 'number' ||
      typeof scale !== 'number'
    )
      return null;
    return { offsetX, offsetY, scale };
  });
}

test('React-Minimap zentriert die Karte und speichert seinen Fold-Zustand', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });

  const minimap = page.locator('#minimap');
  await expect(page.locator('#minimapbox')).toBeVisible();
  const minimapBox = await page.locator('#minimapbox').boundingBox();
  const reportBox = await page.locator('#regionbox').boundingBox();
  if (!minimapBox || !reportBox)
    throw new Error('Minimap oder Bericht hat keine Bounding Box');
  expect(minimapBox.y).toBeLessThan(reportBox.y);
  await expect(page.locator('#minimapbox > h2 > button button')).toHaveCount(0);
  await expect(minimap).toBeVisible();
  await expect
    .poll(() => minimap.evaluate((canvas) => canvas.width))
    .toBeGreaterThan(0);
  await expect
    .poll(async () => {
      const current = await readViewport(page);
      return current !== null && current.scale > 0;
    })
    .toBe(true);

  const before = await readViewport(page);
  if (!before) throw new Error('Kein Viewport gespeichert');
  const box = await minimap.boundingBox();
  if (!box || box.width < 20 || box.height < 20)
    throw new Error('Minimap hat keine brauchbare Größe');
  const summaryBox = await page
    .locator('#minimapbox > h2 > button')
    .boundingBox();
  const popoutBox = await page.locator('#minimappop').boundingBox();
  if (!summaryBox || !popoutBox)
    throw new Error('Minimap-Header oder Popout-Button fehlt');
  const summaryCenter = summaryBox.y + summaryBox.height / 2;
  const popoutCenter = popoutBox.y + popoutBox.height / 2;
  expect(Math.abs(summaryCenter - popoutCenter)).toBeLessThanOrEqual(1);
  expect(popoutBox.y + popoutBox.height).toBeLessThanOrEqual(box.y);

  await minimap.click({ position: { x: 8, y: 8 } });
  await expect
    .poll(async () => {
      const current = await readViewport(page);
      return (
        current !== null &&
        (current.offsetX !== before.offsetX ||
          current.offsetY !== before.offsetY)
      );
    })
    .toBe(true);

  await page.locator('#minimapbox > h2 > button').click();
  await expect(page.locator('#minimapbox > h2 > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await page.reload();
  await expect(page.locator('#minimapbox > h2 > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(errors).toEqual([]);
});

test('React-Minimap Popout synchronisiert, skaliert und schließt', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#minimap')).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () => {
      const current = await readViewport(page);
      return current !== null && current.scale > 0;
    })
    .toBe(true);
  const before = await readViewport(page);
  if (!before) throw new Error('Kein Viewport gespeichert');

  const pipPagePromise = page.context().waitForEvent('page');
  await page.getByRole('button', { name: 'Minimap ausklappern' }).click();
  const pipPage = await pipPagePromise;
  const pipCanvas = pipPage.locator('#minimappip');
  await expect(pipCanvas).toBeVisible();
  await expect(pipPage).toHaveTitle('portolan · Übersicht');
  await expect(page.locator('#minimap')).toBeHidden();
  await expect(page.locator('#minimappipped')).toBeVisible();

  const initialSize = await pipCanvas.evaluate((canvas) => ({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
  }));
  expect(initialSize.width).toBe(initialSize.windowWidth);
  expect(initialSize.height).toBe(initialSize.windowHeight);

  await pipPage.setViewportSize({ width: 500, height: 400 });
  await expect
    .poll(() =>
      pipCanvas.evaluate((canvas) => ({
        width: canvas.clientWidth,
        height: canvas.clientHeight,
      })),
    )
    .toEqual({ width: 500, height: 400 });

  const pipBox = await pipCanvas.boundingBox();
  if (!pipBox) throw new Error('Popout-Canvas nicht messbar');
  await pipCanvas.click({
    position: { x: pipBox.width * 0.25, y: pipBox.height * 0.25 },
  });
  await expect
    .poll(async () => {
      const current = await readViewport(page);
      return (
        current !== null &&
        (current.offsetX !== before.offsetX ||
          current.offsetY !== before.offsetY ||
          current.scale !== before.scale)
      );
    })
    .toBe(true);

  await pipPage.close();
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(window.documentPictureInPicture?.window)),
    )
    .toBe(false);
  await expect(page.locator('#minimappipped')).toBeHidden();
  await expect(page.locator('#minimap')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Minimap ausklappern' }),
  ).toBeVisible();
});
