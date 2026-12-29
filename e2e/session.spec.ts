import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

interface StoredViewport {
  plane: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

async function readViewport(page: Page): Promise<StoredViewport | null> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('portolan.session.v1');
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredViewport>;
    if (
      typeof value.plane !== 'number' ||
      typeof value.scale !== 'number' ||
      value.scale <= 0 ||
      typeof value.offsetX !== 'number' ||
      typeof value.offsetY !== 'number'
    )
      return null;
    return {
      plane: value.plane,
      scale: value.scale,
      offsetX: value.offsetX,
      offsetY: value.offsetY,
    };
  });
}

async function hasStoredBinary(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('keyval-store');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const record = await new Promise<unknown>((resolve, reject) => {
        const request = db
          .transaction('keyval', 'readonly')
          .objectStore('keyval')
          .get('portolan.map.v4.tiny.cr#42');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const binary = (record as { binary?: unknown } | null)?.binary;
      return binary instanceof Uint8Array && binary.byteLength > 0;
    } finally {
      db.close();
    }
  });
}

test('React-Session stellt Binärdaten und Viewport nach dem Reload wieder her', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('Runde', {
    timeout: 15_000,
  });
  await expect.poll(() => readViewport(page)).not.toBeNull();
  await expect.poll(() => hasStoredBinary(page)).toBe(true);
  const before = await readViewport(page);
  if (!before) throw new Error('Kein Viewport gespeichert');

  // Ein Browse-Pan verändert die gespeicherte Position; erst danach wird der
  // Reload mit genau diesem Viewport geprüft.
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy + 20, { steps: 4 });
  await page.mouse.up();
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
  const saved = await readViewport(page);
  if (!saved) throw new Error('Kein Viewport nach dem Pan gespeichert');

  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('Runde', {
    timeout: 15_000,
  });
  await expect(page.locator('#report-detail')).toContainText('42');
  await expect(page.locator('#report-detail')).toContainText(
    `${Math.round(saved.scale * 100)} %`,
  );
  await expect
    .poll(async () => {
      const current = await readViewport(page);
      return (
        current !== null &&
        current.plane === saved.plane &&
        current.scale === saved.scale &&
        current.offsetX === saved.offsetX &&
        current.offsetY === saved.offsetY
      );
    })
    .toBe(true);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});
