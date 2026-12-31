import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

async function upload(page: Page, fixture: string) {
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve(`test/fixtures/${fixture}`));
  await expect(page.locator('aside')).toContainText(fixture, {
    timeout: 15_000,
  });
}

test('React-Sidebar zeigt Regionsdetails, Insel-Kontext und persistente Folds', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await upload(page, 'tiny2.cr');

  await expect(page.locator('#legendbox')).toBeVisible();
  await expect(page.locator('#legend li')).toHaveCount(3);
  await expect(page.locator('#legend li[data-terrain="plains"]')).toContainText(
    '2',
  );
  await expect(page.locator('#legend li[data-terrain="ocean"]')).toContainText(
    '1',
  );
  await expect(page.locator('#legend li[data-terrain="desert"]')).toContainText(
    '1',
  );

  const canvas = page.locator('#map');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });

  await expect(page.locator('#detail')).toContainText('Zweitheim');
  await expect(page.locator('#detail')).toContainText('(0, 0) · Ebene 0');
  await expect(page.locator('#detail')).toContainText('Insel Zwei');
  await expect(page.locator('#region-tags')).toHaveCount(0);
  await expect(page.locator('#legendbox > button')).toHaveText(
    'Terrain · Insel Zwei',
  );
  await expect(page.locator('#legend li')).toHaveCount(2);
  await expect(page.locator('#legend li[data-terrain="plains"]')).toContainText(
    '2',
  );
  await expect(page.locator('#legend li[data-terrain="desert"]')).toContainText(
    '1',
  );

  await page.locator('#regionbox > button').click();
  await expect(page.locator('#regionbox > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await page.locator('#legendbox > button').click();
  await expect(page.locator('#legendbox > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('aside')).toContainText('tiny2.cr', {
    timeout: 15_000,
  });
  await expect(page.locator('#regionbox > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.locator('#legendbox > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(errors).toEqual([]);
});

test('React-Bericht faltet sich und die Ebenenauswahl ist ein Base-UI-Select', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await upload(page, 'tiny.cr');

  const reportFold = page.locator('#reportbox');
  const planeSelect = page.locator('#plane-select');
  await expect(reportFold.locator(':scope > button')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(planeSelect).toHaveText('Ebene 0');

  const reportDetails = page.locator('#report-detail');
  await expect(reportDetails).toHaveJSProperty('tagName', 'DL');
  await expect(reportDetails.locator('dt')).toHaveText([
    'Name',
    'Regionen',
    'Ebenen',
    'Spiel',
    'Runde',
    'Zoom',
  ]);
  await expect(reportDetails.locator('dd').first()).toContainText('tiny.cr');
  await expect(reportDetails).toContainText('Testspiel');
  await expect(reportDetails).toContainText('42');

  await planeSelect.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('option', { name: 'Ebene 1', exact: true }).click();
  await expect(planeSelect).toHaveText('Ebene 1');

  await reportFold.locator(':scope > button').click();
  await expect(reportFold.locator(':scope > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(planeSelect).toBeHidden();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('aside')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
  await expect(reportFold.locator(':scope > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await reportFold.locator(':scope > button').click();
  await expect(reportFold.locator(':scope > button')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(planeSelect).toHaveText('Ebene 1');
  await planeSelect.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('option', { name: 'Ebene 0', exact: true }).click();
  await expect(planeSelect).toHaveText('Ebene 0');
  expect(errors).toEqual([]);
});

test('React-Terrain-Legende zeigt Raw-Namen und folgt dem Kartenstil', async ({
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
  await upload(page, 'tiny.cr');
  await expect(
    page.locator('#legend li[data-terrain="unknown"]'),
  ).toContainText('Dungeon');

  const firstFill = page.locator('#legend .fill').first();
  await expect(firstFill).toHaveCSS('background-image', /terrain\//);
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Ansicht', exact: true })
    .click();
  const plainStyle = page.getByRole('menuitemradio', {
    name: 'Schlicht',
    exact: true,
  });
  const classicStyle = page.getByRole('menuitemradio', {
    name: 'Klassisch',
    exact: true,
  });
  await expect(plainStyle.locator('svg.lucide-circle')).toBeVisible();
  await expect(classicStyle.locator('svg.lucide-circle-dot')).toBeVisible();
  await plainStyle.click();
  await expect(plainStyle.locator('svg.lucide-circle-dot')).toBeVisible();
  await expect(classicStyle.locator('svg.lucide-circle')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(firstFill).toHaveCSS('background-image', 'none');
  expect(errors).toEqual([]);
});
