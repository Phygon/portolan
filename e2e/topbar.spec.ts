import { expect, test } from '@playwright/test';

test('React-Menüleiste ist linksbündig und der Sidebar-Button bleibt rechts', async ({
  page,
}) => {
  await page.goto('/');

  const header = page.locator('#topbar');
  const buttons = header.locator('button');
  await expect(buttons).toHaveCount(12);

  let previousRight = 0;
  for (let index = 0; index < 11; index += 1) {
    const box = await buttons.nth(index).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThan(previousRight);
    previousRight = box!.x + box!.width;
  }

  const sidebar = page.getByRole('button', {
    name: 'Sidebar ausblenden',
    exact: true,
  });
  const sidebarBox = await sidebar.boundingBox();
  const headerBox = await header.boundingBox();
  expect(sidebarBox).not.toBeNull();
  expect(headerBox).not.toBeNull();
  expect(sidebarBox!.x).toBeGreaterThan(previousRight);
  expect(sidebarBox!.x + sidebarBox!.width).toBeGreaterThan(
    headerBox!.x + headerBox!.width - 100,
  );

  const separator = header.locator('hr');
  await expect(separator).toBeVisible();
  await expect(separator).toHaveAttribute('aria-orientation', 'vertical');
  const viewBox = await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Ansicht', exact: true })
    .boundingBox();
  const selectBox = await page.locator('#selecttool').boundingBox();
  const zoneBox = await page.locator('#zonetool').boundingBox();
  const pinBox = await page.locator('#pintool').boundingBox();
  const separatorBox = await separator.boundingBox();
  expect(viewBox).not.toBeNull();
  expect(selectBox).not.toBeNull();
  expect(zoneBox).not.toBeNull();
  expect(pinBox).not.toBeNull();
  expect(separatorBox).not.toBeNull();
  expect(separatorBox!.x).toBeGreaterThan(viewBox!.x + viewBox!.width);
  expect(separatorBox!.x).toBeLessThan(selectBox!.x);
  expect(selectBox!.x + selectBox!.width).toBeLessThan(zoneBox!.x);
  expect(zoneBox!.x + zoneBox!.width).toBeLessThan(pinBox!.x);
});

test('React-Menüleisten-Buttons nutzen einheitliche Tooltips', async ({
  page,
}) => {
  await page.goto('/');

  const cases = [
    {
      button: page.getByRole('button', {
        name: 'Versionshistorie',
        exact: true,
      }),
      label: 'Versionshistorie',
    },
    {
      button: page
        .getByRole('menubar')
        .getByRole('menuitem', { name: 'Datei', exact: true }),
      label: 'Datei-Menü',
    },
    {
      button: page
        .getByRole('menubar')
        .getByRole('menuitem', { name: 'Karten', exact: true }),
      label: 'Gespeicherte Karten — umschalten und löschen',
    },
    {
      button: page
        .getByRole('menubar')
        .getByRole('menuitem', { name: 'Ansicht', exact: true }),
      label: 'Kartenansicht und Overlay-Optionen',
    },
    { button: page.locator('#selecttool'), label: 'Auswahl-Werkzeug' },
    { button: page.locator('#zonetool'), label: 'Zonen-Werkzeug' },
    { button: page.locator('#pintool'), label: 'Pin-Werkzeug' },
    {
      button: page.getByRole('button', {
        name: 'Karte einpassen',
        exact: true,
      }),
      label: 'Ganze Ebene einpassen',
    },
    {
      button: page.getByRole('button', {
        name: 'Sidebar ausblenden',
        exact: true,
      }),
      label: 'Sidebar ausblenden',
    },
  ];

  for (const { button, label } of cases) {
    await button.hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText(label);
    await expect(tooltip).toHaveCSS('background-color', 'rgb(223, 229, 236)');
    await expect(tooltip).toHaveCSS('color', 'rgb(18, 22, 28)');
    await page.mouse.move(0, 0);
    await expect(tooltip).toBeHidden();
  }
});

test('Base-UI-Menüleiste navigiert zwischen Datei, Karten und Ansicht', async ({
  page,
}) => {
  await page.goto('/');

  const menubar = page.getByRole('menubar');
  const file = menubar.getByRole('menuitem', { name: 'Datei', exact: true });
  const maps = menubar.getByRole('menuitem', {
    name: 'Karten',
    exact: true,
  });
  const view = menubar.getByRole('menuitem', {
    name: 'Ansicht',
    exact: true,
  });
  await expect(menubar).toHaveAttribute('aria-orientation', 'horizontal');

  await file.focus();
  await page.keyboard.press('ArrowRight');
  await expect(maps).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(view).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(maps).toBeFocused();
});
