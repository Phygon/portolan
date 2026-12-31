import { expect, test } from '@playwright/test';

test('Ansichtsmenü bleibt im Browserfenster und scrollt intern', async ({
  page,
}) => {
  const viewport = { width: 900, height: 360 };
  await page.setViewportSize(viewport);
  await page.goto('/');
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Ansicht', exact: true })
    .click();

  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error('Ansichtsmenü hat keine Position');
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);

  const scroller = menu.locator('.overflow-y-auto');
  await expect(scroller).toBeVisible();
  const dimensions = await scroller.evaluate((element) => ({
    clientHeight: (element as HTMLElement).clientHeight,
    scrollHeight: (element as HTMLElement).scrollHeight,
  }));
  expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight);
});

test('Menüitems sind kompakt', async ({ page }) => {
  await page.goto('/');
  const menubar = page.getByRole('menubar');
  const visibleMenu = page.locator('[role="menu"]:visible');

  await menubar.getByRole('menuitem', { name: 'Datei', exact: true }).click();
  await expect(visibleMenu.getByRole('menuitem').first()).toHaveCSS(
    'padding-top',
    '4px',
  );
  await page.keyboard.press('Escape');
  await expect(visibleMenu).toHaveCount(0);

  await menubar.getByRole('menuitem', { name: 'Ansicht', exact: true }).click();
  await expect(visibleMenu.getByRole('menuitemradio').first()).toHaveCSS(
    'padding-top',
    '4px',
  );
  await expect(visibleMenu.getByRole('menuitemcheckbox').first()).toHaveCSS(
    'padding-top',
    '4px',
  );
  await expect(
    visibleMenu.getByRole('group', { name: 'Kartenstil', exact: true }),
  ).toHaveCSS('row-gap', 'normal');
  await expect(
    visibleMenu.getByRole('group', { name: 'Beschriftung', exact: true }),
  ).toHaveCSS('row-gap', 'normal');
  await expect(
    visibleMenu.getByText('Beschriftung', { exact: true }),
  ).toHaveCSS('padding-bottom', '4px');
  await expect(visibleMenu.locator('.overflow-y-auto')).toHaveCSS(
    'row-gap',
    '4px',
  );
});
