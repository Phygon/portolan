import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

test('React-Sidebar gibt ihren Platz an die Karte zurück', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('#canvaswrap');
  const before = await canvas.boundingBox();
  if (!before) throw new Error('Karte hat keine Bounding Box');

  const hideSidebar = page.getByRole('button', {
    name: 'Sidebar ausblenden',
    exact: true,
  });
  await expect(hideSidebar.locator('svg')).toHaveClass(
    /lucide-panel-right-close/,
  );
  await hideSidebar.click();
  await expect(page.locator('aside')).toHaveCount(0);
  const showSidebar = page.getByRole('button', {
    name: 'Sidebar einblenden',
    exact: true,
  });
  await expect(showSidebar.locator('svg')).toHaveClass(
    /lucide-panel-right-open/,
  );

  const after = await canvas.boundingBox();
  if (!after) throw new Error('Karte hat keine Bounding Box');
  const mainWidth = await page
    .locator('main')
    .evaluate((element) => element.getBoundingClientRect().width);
  const toolbar = (await page.locator('#toolbar').boundingBox())!;
  expect(after.width).toBe(mainWidth - toolbar.width);
  expect(after.width).toBeGreaterThan(before.width);
});

test('React-Shell lädt einen CR-Bericht und rendert die Karte', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('Portolan · Das ultimative Kartentool');
  await expect(page.locator('#root')).toBeVisible();
  await expect(page.locator('#status')).toHaveText(
    'CR-Bericht hier ablegen oder über „Datei“ öffnen.',
  );
  await expect(page.locator('#topbar svg.lucide').first()).toBeVisible();
  expect(await page.locator('i[data-lucide]').count()).toBe(0);
  for (const name of ['Datei', 'Karten', 'Ansicht']) {
    await expect(
      page.getByRole('menubar').getByRole('menuitem', { name }),
    ).toHaveCSS('height', '32px');
  }
  for (const name of ['Karte einpassen', 'Sidebar ausblenden']) {
    const button = page.getByRole('button', { name });
    await expect(button).toHaveCSS('height', '32px');
    await expect(button).toHaveCSS('width', '32px');
    await expect(button).toHaveCSS('padding-left', '0px');
    await expect(button).toHaveCSS('padding-right', '0px');
  }
  await expect(page.locator('#drop span')).toHaveText(
    'CR-Bericht hier ablegen',
  );

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei' })
    .click();
  const openMap = page.getByRole('menuitem', {
    name: 'Karte öffnen…',
    exact: true,
  });
  await expect(openMap).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: /Karte schließen/ }),
  ).toBeDisabled();
  await expect(openMap.locator('svg')).toHaveClass(/lucide-map/);
  await expect(
    page
      .getByRole('menubar')
      .getByRole('menuitem', { name: 'Datei', exact: true })
      .locator('svg'),
  ).toHaveClass(/lucide-folder-open/);
  await page.keyboard.press('Escape');

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Ansicht' })
    .click();
  const viewPopover = page.getByRole('menu');
  await expect(viewPopover).toBeVisible();
  await expect(
    viewPopover.getByText('Kartenansicht', { exact: true }),
  ).toHaveCount(0);
  for (const category of [
    'Karte',
    'Beschriftung & Marker',
    'Schifffahrt',
    'Eigene Overlays',
  ]) {
    await expect(
      viewPopover.getByRole('group', { name: category, exact: true }),
    ).toBeVisible();
  }
  await expect(
    viewPopover.getByText('Kartenstil', { exact: true }),
  ).toHaveCount(0);
  await expect(
    viewPopover.getByRole('group', { name: 'Kartenstil', exact: true }),
  ).toBeVisible();
  const islandNames = page.getByRole('menuitemcheckbox', {
    name: 'Inselnamen',
    exact: true,
  });
  const nextIslandNames =
    (await islandNames.getAttribute('aria-checked')) !== 'true';
  await page.getByText('Inselnamen', { exact: true }).click();
  await expect(islandNames).toHaveAttribute(
    'aria-checked',
    String(nextIslandNames),
  );
  await page.keyboard.press('Escape');

  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page).toHaveTitle('Portolan · tiny');
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.getByRole('status').last()).toContainText('Regionen');
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei', exact: true })
    .click();
  await expect(
    page.getByRole('menuitem', { name: /Karte schließen/ }),
  ).toBeEnabled();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('React-Drop-Zone reagiert auf Datei-Drag über leerer und offener Karte', async ({
  page,
}) => {
  const drag = (type: string): Promise<void> =>
    page.evaluate((eventType) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['test'], 'tiny.cr'));
      document.querySelector('#canvaswrap')?.dispatchEvent(
        new DragEvent(eventType, {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    }, type);

  await page.goto('/');
  await expect(page.locator('#drop small:not(.drop-note)')).toBeVisible();
  await expect(page.locator('#drop .drop-note')).toBeHidden();
  await drag('dragenter');
  await expect(page.locator('#canvaswrap')).toHaveClass(/dragging/);
  await expect(page.locator('#drop')).toBeVisible();
  await expect(page.locator('#drop small:not(.drop-note)')).toBeVisible();
  await expect(page.locator('#drop .drop-note')).toBeHidden();
  await drag('dragleave');
  await expect(page.locator('#canvaswrap')).not.toHaveClass(/dragging/);
  await expect(page.locator('#drop')).toBeVisible();

  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('Regionen', {
    timeout: 15_000,
  });
  await expect(page.locator('#drop')).toBeHidden();

  await drag('dragenter');
  await expect(page.locator('#canvaswrap')).toHaveClass(/dragging/);
  await expect(page.locator('#drop')).toBeVisible();
  await expect(page.locator('#drop')).toHaveClass(/on-map/);
  await expect(page.locator('#drop .drop-note')).toBeVisible();
  await expect(page.locator('#drop .drop-note')).toHaveText(
    'Schliesst die aktuelle Karte.',
  );
  await expect(page.locator('#drop small:not(.drop-note)')).toBeHidden();
  await drag('dragleave');
  await expect(page.locator('#drop')).toBeHidden();
});
