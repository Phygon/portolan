import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

test('React-Sidebar benennt die gewählte Insel um und exportiert sie', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny2.cr'));
  await expect(page.locator('aside')).toContainText('Regionen', {
    timeout: 15_000,
  });

  const canvas = page.locator('#map');
  const input = page.getByLabel('Inselname');
  const clickCenter = async () => {
    const box = await canvas.boundingBox();
    if (!box) throw new Error('Karte hat keine Bounding Box');
    await canvas.click({
      position: { x: box.width / 2, y: box.height / 2 },
    });
  };
  const selectIsland = async () => {
    await clickCenter();
    await page.waitForTimeout(50);
    // A restored selection would make the same click deselect it.
    if (!(await input.isEnabled())) await clickCenter();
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
  await expect(page.locator('aside')).toContainText('tiny2.cr', {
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

test('React-Inselname-Panel faltet sich ohne Separator', async ({ page }) => {
  await page.goto('/');
  const form = page.locator('#islandname').locator('xpath=ancestor::form');
  await expect(form).toHaveCSS('border-top-width', '0px');

  const panel = page.locator('#islandbox');
  await expect(panel).toHaveJSProperty('open', true);
  await expect(panel.locator('summary')).toHaveText('Inselname');
  await panel.locator('summary').click();
  await expect(panel).toHaveJSProperty('open', false);
  await expect(page.locator('#islandname')).toBeHidden();

  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#islandbox')).toHaveJSProperty('open', false);
});

test('Inselnamen aufräumen: teilen, zusammenfassen, zurücknehmen', async ({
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
  await expect(page.locator('aside')).toContainText('insel.cr');

  await page.locator('#selecttool').click();
  await page.locator('#map').click();
  await page.getByLabel('Zur Insel').fill('Neuland');
  await page.getByRole('button', { name: 'Als Insel benennen' }).click();
  await expect(page.locator('#status')).toContainText('1 Hex gehören');

  await page.locator('#selecttool').click();
  await page.locator('#map').click();
  await expect(page.locator('#islandname')).toHaveValue('Neuland');
  await page.locator('#islandmerge').click();
  await expect(page.locator('#islandbox')).toContainText('49 Hex');

  await page.locator('#islandunpin').click();
  await expect(page.locator('#islandname')).toHaveValue('');
});
