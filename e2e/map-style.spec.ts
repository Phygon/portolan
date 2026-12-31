import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

async function openViewMenu(page: Page): Promise<void> {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Ansicht', exact: true })
    .click();
}

async function warmCorner(page: Page): Promise<boolean> {
  const [r, , b] = await page.locator('#map').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D nicht verfügbar');
    return [...context.getImageData(4, 4, 1, 1).data.slice(0, 3)];
  });
  return r > b + 10;
}

test('React-Kartenstil: Seekarte sofort, in der Legende und nach dem Reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  // Seekarte is the default; this test is about the region graphics
  await page.addInitScript(() => {
    if (!localStorage.getItem('portolan.view.v1'))
      localStorage.setItem('portolan.view.v1', '{"style":"classic"}');
  });
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });

  const corner = () =>
    page.locator('#map').evaluate((element) => {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas 2D nicht verfügbar');
      return [...context.getImageData(4, 4, 1, 1).data.slice(0, 3)];
    });
  const swatch = page.locator('#legend .swatch .fill').first();
  expect(await corner()).toEqual([0x12, 0x16, 0x1c]);
  await expect(swatch).toHaveCSS('background-image', /terrain\//);

  await openViewMenu(page);
  await page
    .getByRole('menuitemradio', { name: 'Seekarte', exact: true })
    .click();
  await page.keyboard.press('Escape');
  await expect.poll(() => warmCorner(page)).toBe(true);
  await expect(swatch).toHaveCSS('background-image', 'none');

  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
  await expect.poll(() => warmCorner(page)).toBe(true);
  await expect(page.locator('#legend .swatch .fill').first()).toHaveCSS(
    'background-image',
    'none',
  );
  await openViewMenu(page);
  await expect(
    page
      .getByRole('menuitemradio', { name: 'Seekarte', exact: true })
      .locator('svg.lucide-circle-dot'),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // Der Export übernimmt den gespeicherten Stil; sein eigenes Papier ersetzt
  // den Hintergrund.
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei', exact: true })
    .click();
  await page.getByRole('menuitem', { name: /PNG exportieren/ }).click();
  await expect(page.locator('#pngdlg')).toBeVisible();
  await expect(page.locator('#pngstyle')).toHaveText('Seekarte');
  await expect(page.locator('#pngbg')).toBeDisabled();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pngsave').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.png$/);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});
