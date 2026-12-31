import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

async function openPngDialog(page: Page): Promise<void> {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei', exact: true })
    .click();
  await page.getByRole('menuitem', { name: /PNG exportieren/ }).click();
  await expect(page.locator('#pngdlg')).toBeVisible();
}

async function choosePngScope(page: Page, label: string): Promise<void> {
  await page.locator('#pngscope').click();
  await page.getByRole('option', { name: label, exact: true }).click();
}

async function savePng(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pngsave').click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('PNG-Download hat keinen lokalen Pfad');
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
}

function pngSize(bytes: Buffer): { width: number; height: number } {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function plannedPngSize(
  text: string | null,
  label: string,
): { width: number; height: number } {
  const match = new RegExp(`${label}: (\\d+) × (\\d+) px`).exec(text ?? '');
  if (!match) throw new Error(`PNG-Größe für ${label} fehlt`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

test('React-Menü exportiert CR und PNG', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei' })
    .click();
  const crDownload = page.waitForEvent('download');
  await page
    .getByRole('menuitem', { name: 'CR exportieren', exact: true })
    .click();
  const cr = await crDownload;
  expect(cr.suggestedFilename()).toMatch(/\.cr$/);
  await expect(page.getByRole('status').last()).toContainText(
    '.cr gespeichert',
  );

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei' })
    .click();
  await page.getByRole('menuitem', { name: /PNG exportieren/ }).click();
  await expect(page.locator('#pngdlg')).toBeVisible();
  const deepCheckbox = page.locator('#pngdeep');
  const nextDeep = !(await deepCheckbox.isChecked());
  await page.getByText('Tiefsee abdunkeln', { exact: true }).click();
  await expect(deepCheckbox).toHaveAttribute('aria-checked', String(nextDeep));

  await page.locator('#pngscope').click();
  await expect(
    page.getByRole('option', { name: 'gewählte Insel', exact: true }),
  ).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await page.locator('#pngzoom').click();
  await page.getByRole('option', { name: '16', exact: true }).click();
  await expect(page.locator('#pngzoom')).toHaveText('16');

  await page.locator('#pngstyle').click();
  await page.getByRole('option', { name: 'Seekarte', exact: true }).click();
  await expect(page.locator('#pngstyle')).toHaveText('Seekarte');
  await expect(page.locator('#pngbg')).toBeDisabled();

  await page.locator('#pngstyle').click();
  await page.getByRole('option', { name: 'Klassisch', exact: true }).click();
  await page.locator('#pngbg').click();
  await page.getByRole('option', { name: 'weiß', exact: true }).click();
  await expect(page.locator('#pngbg')).toHaveText('weiß');

  await page.locator('#pngscope').click();
  await page
    .getByRole('option', { name: 'Ansicht (1:1 vom Bildschirm)', exact: true })
    .click();
  const { name, bytes } = await savePng(page);
  expect(name).toBe('tiny-ansicht.png');
  const canvasSize = await page
    .locator('#map')
    .evaluate((canvas: HTMLCanvasElement) => ({
      width: canvas.width,
      height: canvas.height,
    }));
  expect(pngSize(bytes)).toEqual(canvasSize);
  expect(bytes.includes(Buffer.from('sRGB'))).toBe(true);
  expect(bytes.includes(Buffer.from('Software'))).toBe(true);
  expect(bytes.includes(Buffer.from('Screen view'))).toBe(true);
  expect(bytes.includes(Buffer.from('tiny.cr'))).toBe(false);
  await expect(page.getByRole('status').last()).toContainText(
    'PNG gespeichert',
  );
  expect(errors).toEqual([]);
});

test('React-PNG-Export exportiert die ganze Karte mit fester Zoomstufe', async ({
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
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });

  await openPngDialog(page);
  const automaticSize = await page.locator('#pngsize').textContent();
  await page.locator('#pngzoom').click();
  await page.getByRole('option', { name: '16', exact: true }).click();
  const sizeText = await page.locator('#pngsize').textContent();
  expect(sizeText).not.toBe(automaticSize);
  await expect(page.locator('#pngsize')).toContainText('ganze Karte');
  await expect(page.locator('#pngsize')).toContainText('16 px/Hex');
  const planned = plannedPngSize(sizeText, 'ganze Karte');

  const { name, bytes } = await savePng(page);
  expect(name).toBe('tiny-ebene-0.png');
  expect(pngSize(bytes)).toEqual(planned);
  expect(bytes.includes(Buffer.from('Full plane'))).toBe(true);
  expect(bytes.includes(Buffer.from('Terrain images'))).toBe(true);
  expect(bytes.includes(Buffer.from('Zoom 16 px/hex'))).toBe(true);
  expect(bytes.includes(Buffer.from('tiny.cr'))).toBe(false);
  await expect(page.getByRole('status').last()).toContainText(
    'PNG gespeichert',
  );
  await expect(page.locator('#pngdlg')).toBeHidden();
  expect(errors).toEqual([]);
});

test('React-PNG-Export verwendet die gewählte Insel', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });

  // Die Suche wählt Testheim über denselben Renderer-Pfad wie ein Kartenklick.
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#regionbox')).toContainText('Insel Test');

  await openPngDialog(page);
  await page.locator('#pngscope').click();
  const islandOption = page.getByRole('option', {
    name: 'gewählte Insel',
    exact: true,
  });
  await expect(islandOption).toBeEnabled();
  await islandOption.click();
  await expect(page.locator('#pngsize')).toContainText('Insel:');
  await expect(page.locator('#pngsize')).toContainText('64 px/Hex');
  const planned = plannedPngSize(
    await page.locator('#pngsize').textContent(),
    'Insel',
  );

  const { name, bytes } = await savePng(page);
  expect(name).toBe('tiny-insel-Insel-Test.png');
  expect(pngSize(bytes)).toEqual(planned);
  expect(bytes.includes(Buffer.from('sRGB'))).toBe(true);
  expect(bytes.includes(Buffer.from('Software'))).toBe(true);
  expect(bytes.includes(Buffer.from('Selected island'))).toBe(true);
  expect(bytes.includes(Buffer.from('tiny.cr'))).toBe(false);
  await expect(page.getByRole('status').last()).toContainText(
    'PNG gespeichert',
  );
  expect(errors).toEqual([]);
});

test('React-PNG-Export verwendet die markierten Regionen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });

  await page.locator('#selecttool').click();
  await page.locator('#select-all').click();
  await expect(page.locator('#selectcount')).toHaveText('6 markiert');

  await openPngDialog(page);
  await choosePngScope(page, 'markierte Regionen');
  await expect(page.locator('#pngsize')).toContainText('Auswahl:');
  await expect(page.locator('#pngsize')).toContainText('64 px/Hex');
  const planned = plannedPngSize(
    await page.locator('#pngsize').textContent(),
    'Auswahl',
  );

  const { name, bytes } = await savePng(page);
  expect(name).toBe('tiny-auswahl.png');
  expect(pngSize(bytes)).toEqual(planned);
  expect(bytes.includes(Buffer.from('sRGB'))).toBe(true);
  expect(bytes.includes(Buffer.from('Software'))).toBe(true);
  expect(bytes.includes(Buffer.from('Selected regions'))).toBe(true);
  expect(bytes.includes(Buffer.from('tiny.cr'))).toBe(false);
  await expect(page.locator('#selectcount')).toHaveText('6 markiert');
  await expect(page.getByRole('status').last()).toContainText(
    'PNG gespeichert',
  );
  expect(errors).toEqual([]);
});

test('React-Shell stellt den letzten Bericht nach einem Reload wieder her', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });
  // both halves of a restore: the view in localStorage, the map in IndexedDB
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((done) => {
            if (!localStorage.getItem('portolan.session.v1'))
              return done(false);
            const open = indexedDB.open('keyval-store');
            // never create the database: the app's store would be missing
            open.onupgradeneeded = () => open.transaction?.abort();
            open.onerror = () => done(false);
            open.onsuccess = () => {
              const get = open.result
                .transaction('keyval')
                .objectStore('keyval')
                .get('portolan.maps.v1');
              get.onsuccess = () => done(Boolean(get.result));
            };
          }),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
  await expect(page.getByRole('status').last()).toContainText('Regionen');
});

test('PNG-Dialog übernimmt Regionsnamen und Koordinaten aus der Ansicht', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'portolan.view.v1',
      JSON.stringify({ regionNames: false, coords: false }),
    );
  });
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('Regionen');
  await openPngDialog(page);
  await expect(page.locator('#pngnames')).not.toBeChecked();
  await expect(page.locator('#pngcoords')).not.toBeChecked();
});
