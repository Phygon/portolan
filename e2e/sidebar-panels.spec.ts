import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

async function upload(page: Page, fixture: string) {
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve(`test/fixtures/${fixture}`));
  await expect(page.locator('#report-detail')).toContainText(fixture, {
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
  await expect(page.locator('#legend [data-group="land"] h3')).toHaveText(
    /^Land\d+$/,
  );
  await expect(page.locator('#legend [data-group="other"] h3')).toHaveText(
    /^Kein Land\d+$/,
  );

  const canvas = page.locator('#map');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });

  await expect(page.locator('#detail')).toContainText('Zweitheim');
  await expect(page.locator('#detail')).toContainText('(0, 0) · Ebene 0');
  await expect(page.locator('#detail')).toContainText('Insel Zwei');
  await expect(page.locator('#region-tags')).toHaveCount(0);
  await expect(page.locator('#legendbox > h2 > button')).toHaveText(
    'Terrain · Insel Zwei',
  );
  await expect(page.locator('#legend li')).toHaveCount(2);
  await expect(page.locator('#legend li[data-terrain="plains"]')).toContainText(
    '2',
  );
  await expect(page.locator('#legend li[data-terrain="desert"]')).toContainText(
    '1',
  );

  await page.locator('#regionbox > h2 > button').click();
  await expect(page.locator('#regionbox > h2 > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await page.locator('#legendbox > h2 > button').click();
  await expect(page.locator('#legendbox > h2 > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny2.cr', {
    timeout: 15_000,
  });
  await expect(page.locator('#regionbox > h2 > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.locator('#legendbox > h2 > button')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(errors).toEqual([]);
});

test('Kopfzeile zeigt die geladene Karte und wählt die Ebene', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await upload(page, 'tiny.cr');

  const planeSelect = page.locator('#plane-select');
  await expect(page.locator('#loadedmap')).toHaveText('tiny · Runde 42');
  await expect(planeSelect).toHaveText('Ebene 0');

  const details = page.locator('#report-detail');
  await expect(details).toBeHidden();
  await page.locator('#loadedmap').hover();
  await expect(details).toBeVisible();
  await expect(details.locator('dt')).toHaveText([
    'Name',
    'Regionen',
    'Ebenen',
    'Spiel',
    'Runde',
    'Zoom',
  ]);
  await expect(details).toContainText('Testspiel');

  await planeSelect.click();
  await page.getByRole('option', { name: 'Ebene 1', exact: true }).click();
  await expect(planeSelect).toHaveText('Ebene 1');
  const zoom = page.locator('#zoomlevel');
  const back = page.getByRole('button', { name: 'Vorige Ansicht' });
  await expect(back).toBeDisabled();
  const before = await zoom.textContent();
  await zoom.click();
  await expect(zoom).toHaveText('100 %');
  await back.click();
  await expect(zoom).toHaveText(before!);
  await expect(back).toBeDisabled();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(planeSelect).toHaveText('Ebene 1', { timeout: 15_000 });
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
