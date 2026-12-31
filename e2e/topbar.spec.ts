import { expect, test } from '@playwright/test';

test('React-Menüleiste ist linksbündig und der Sidebar-Button bleibt rechts', async ({
  page,
}) => {
  await page.goto('/');

  const header = page.locator('#topbar');
  const view = page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Ansicht', exact: true });
  const sidebar = page.getByRole('button', {
    name: 'Sidebar ausblenden',
    exact: true,
  });
  const viewBox = (await view.boundingBox())!;
  const sidebarBox = (await sidebar.boundingBox())!;
  const headerBox = (await header.boundingBox())!;
  expect(sidebarBox.x).toBeGreaterThan(viewBox.x + viewBox.width);
  expect(sidebarBox.x + sidebarBox.width).toBeGreaterThan(
    headerBox.x + headerBox.width - 100,
  );

  // die Werkzeuge stehen untereinander am linken Rand der Karte
  const tools = page.locator('#toolbar button');
  await expect(tools).toHaveCount(6);
  const map = (await page.locator('#map').boundingBox())!;
  let previousBottom = headerBox.y + headerBox.height;
  for (let index = 0; index < 6; index += 1) {
    const box = (await tools.nth(index).boundingBox())!;
    expect(box.y).toBeGreaterThan(previousBottom);
    expect(box.x + box.width).toBeLessThanOrEqual(map.x);
    previousBottom = box.y + box.height;
  }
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
    { button: page.locator('#selecttool'), label: 'Auswahl-WerkzeugA' },
    {
      button: page.locator('#zonetool'),
      label: 'Zonen-Werkzeug · Rechtsklick: ausblendenZ',
    },
    {
      button: page.locator('#pintool'),
      label: 'Pin-Werkzeug · Rechtsklick: ausblendenP',
    },
    {
      button: page.getByRole('button', {
        name: 'Karte einpassen',
        exact: true,
      }),
      label: 'Ganze Ebene einpassen0',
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

test('Tasten wählen Werkzeuge und Zoom, aber nicht beim Tippen', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles('test/fixtures/tiny.cr');
  await expect(page.locator('#loadedmap')).toBeVisible();

  const zone = page.locator('#zonetool');
  await page.keyboard.press('z');
  await expect(zone).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('z');
  await expect(zone).toHaveAttribute('aria-pressed', 'false');

  await page.locator('#map').click();
  await page.keyboard.press('1');
  await expect(page.locator('#zoomlevel')).toHaveText('100 %');
  await page.keyboard.press('r');
  await expect(page.locator('#zoomlevel')).not.toHaveText('100 %');

  await page
    .getByRole('textbox', { name: 'Taschenrechner oder Namenssuche' })
    .pressSequentially('z1');
  await expect(zone).toHaveAttribute('aria-pressed', 'false');
});
