import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

async function upload(page: Page, fixture: string): Promise<void> {
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve(`test/fixtures/${fixture}`));
  await expect(page.locator('#report-detail')).toContainText(fixture, {
    timeout: 15_000,
  });
}

async function openLibrary(page: Page): Promise<void> {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Karten', exact: true })
    .click();
  const library = page.getByRole('menu');
  await expect(library).toBeVisible();
  await expect(library.getByText('Karten', { exact: true })).toHaveCount(0);
}

test('React-Menüs nutzen dasselbe Popup-Padding', async ({ page }) => {
  await page.goto('/');
  const menubar = page.getByRole('menubar');
  const visibleMenu = page.locator('[role="menu"]:visible');

  await menubar.getByRole('menuitem', { name: 'Datei', exact: true }).click();
  await expect(visibleMenu).toBeVisible();
  const filePadding = await visibleMenu.evaluate(
    (element) => getComputedStyle(element).padding,
  );
  await page.keyboard.press('Escape');
  await expect(visibleMenu).toHaveCount(0);

  await menubar.getByRole('menuitem', { name: 'Karten', exact: true }).click();
  await expect(visibleMenu).toBeVisible();
  const libraryPadding = await visibleMenu.evaluate(
    (element) => getComputedStyle(element).padding,
  );
  expect(libraryPadding).toBe(filePadding);
  await page.keyboard.press('Escape');
  await expect(visibleMenu).toHaveCount(0);

  await menubar.getByRole('menuitem', { name: 'Ansicht', exact: true }).click();
  await expect(visibleMenu).toBeVisible();
  const viewPadding = await visibleMenu.evaluate(
    (element) => getComputedStyle(element).padding,
  );
  expect(viewPadding).toBe(filePadding);
});

test('React-Kartenmenü ist schmaler und nutzt kompakte Items', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await page.goto('/');
  await upload(page, 'tiny.cr');
  await upload(page, 'tiny2.cr');
  await openLibrary(page);

  const library = page.getByRole('menu');
  const box = await library.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error('Kartenmenü hat keine Position');
  expect(box.width).toBe(336);

  const openItem = page.getByRole('menuitem', {
    name: 'tiny.cr öffnen',
    exact: true,
  });
  await expect(openItem).toHaveCSS('padding-top', '4px');
  await expect(openItem).toHaveCSS('padding-bottom', '4px');
  const rowGap = await page
    .locator('[data-map]')
    .first()
    .evaluate((element) => {
      const parent = element.parentElement;
      if (!parent) throw new Error('Karteneintrag hat keinen Listenparent');
      return getComputedStyle(parent).rowGap;
    });
  expect(rowGap).toBe('normal');
});

test('React-Kartenbibliothek schaltet um, schließt und bleibt nach Reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await upload(page, 'tiny.cr');
  await upload(page, 'tiny2.cr');

  await openLibrary(page);
  await expect(page.locator('[data-map]')).toHaveCount(2);
  await expect(
    page.locator('[data-map]').getByText('Runde 42', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('[data-map]').getByText('Runde 43', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'tiny2.cr ist offen', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('menuitem', { name: 'tiny.cr öffnen', exact: true })
    .click();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr');

  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });

  await openLibrary(page);
  await expect(page.locator('[data-map]')).toHaveCount(2);
  await expect(
    page.getByRole('menuitem', { name: 'Karte schließen', exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei', exact: true })
    .click();
  await page.getByRole('menuitem', { name: /Karte schließen/ }).click();
  await expect(page.locator('#drop')).toBeVisible();
  await expect(page.getByRole('status').last()).toHaveText(
    'CR-Bericht hier ablegen oder über „Datei“ öffnen.',
  );
  await openLibrary(page);
  await expect(page.locator('[data-map]')).toHaveCount(2);
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.locator('#drop')).toBeVisible();
  await openLibrary(page);
  await expect(page.locator('[data-map]')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('Kartenmenü: die Pfeiltasten erreichen die Karten', async ({ page }) => {
  await page.goto('/');
  await upload(page, 'tiny.cr');
  await upload(page, 'tiny2.cr');
  // die Bibliothek merkt sich die Karte erst nach dem Öffnen
  await page.waitForTimeout(800);
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Karten', exact: true })
    .focus();
  await page.keyboard.press('Enter');
  const newest = page.getByRole('menuitem', {
    name: 'tiny2.cr ist offen',
    exact: true,
  });
  await expect(newest).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('menuitem', { name: 'tiny2.cr löschen', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#report-detail')).toContainText('tiny.cr');
});

test('React-Kartenbibliothek löscht inaktive und aktive Karten', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await upload(page, 'tiny.cr');
  await upload(page, 'tiny2.cr');
  await openLibrary(page);
  await expect(page.locator('[data-map]')).toHaveCount(2);

  await page
    .getByRole('menuitem', { name: 'tiny.cr löschen', exact: true })
    .click();
  await expect(page.locator('[data-map]')).toHaveCount(1);
  await expect(page.locator('#report-detail')).toContainText('tiny2.cr');

  await page
    .getByRole('menuitem', { name: 'tiny2.cr löschen', exact: true })
    .click();
  await expect(page.locator('[data-map]')).toHaveCount(0);
  await expect(page.locator('#drop')).toBeVisible();

  await page.reload();
  await expect(page.locator('#drop')).toBeVisible();
  await openLibrary(page);
  await expect(page.locator('[data-map]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
