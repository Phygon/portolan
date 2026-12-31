import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

test('React-Insel-Werkzeug benennt die gewählte Insel um und exportiert sie', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny2.cr'));
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });

  const canvas = page.locator('#map');
  const input = page.locator('#islandname');
  const clickCenter = async () => {
    const box = await canvas.boundingBox();
    if (!box) throw new Error('Karte hat keine Bounding Box');
    await canvas.click({
      position: { x: box.width / 2, y: box.height / 2 },
    });
  };
  const selectIsland = async () => {
    await page.locator('#islandtool').click();
    await clickCenter();
    await expect(input).toBeEnabled();
  };

  await selectIsland();
  await expect(input).toHaveValue('Insel Zwei');
  await input.fill('Neues Heim');
  const saveButton = page.getByRole('button', {
    name: 'Speichern',
    exact: true,
  });
  await expect(saveButton.locator('svg')).toBeVisible();
  await saveButton.click();
  await expect(input).toHaveValue('Neues Heim');
  await expect(page.getByRole('status').last()).toContainText(
    'Insel umbenannt',
  );

  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny2.cr', {
    timeout: 15_000,
  });
  await selectIsland();
  await expect(input).toHaveValue('Neues Heim');

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei' })
    .click();
  const downloadPromise = page.waitForEvent('download');
  await page
    .getByRole('menuitem', { name: 'CR exportieren', exact: true })
    .click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('CR-Download hat keinen lokalen Pfad');
  const exported = await readFile(path, 'utf8');
  expect(exported).toContain('"Neues Heim";Insel');
  expect(errors).toEqual([]);
});

test('Insel-Werkzeug: Felder malen, zusammenfassen, zurücknehmen', async ({
  page,
}) => {
  let cr = 'VERSION 69\n"UTF-8";charset\n';
  for (let y = -3; y <= 3; y++)
    for (let x = -3; x <= 3; x++)
      cr += `REGION ${x - Math.floor(y / 2)} ${y}\n"Ebene";Terrain\n`;
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'insel.cr',
    mimeType: 'text/plain',
    buffer: Buffer.from(cr),
  });
  await expect(page.locator('#report-detail')).toContainText('insel.cr');
  await page.locator('#islandtool').click();

  // new island: name it, then drag across the land
  await page.getByLabel('Neue Insel').fill('Neuland');
  const box = (await page.locator('#map').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 60, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 20 });
  await page.mouse.up();
  await expect(page.locator('#status')).toContainText('Hex gehören zu Neuland');
  await expect(page.locator('#islandname')).toHaveValue('Neuland');

  await page.locator('#islandmerge').click();
  await expect(page.locator('#islandpanel')).toContainText('49 Hex');
  await page.locator('#islandunpin').click();
  await expect(page.locator('#islandname')).toHaveValue('');
});
