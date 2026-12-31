import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

test('React-Rechtsklick kopiert Regionsdaten und schließt das Menü', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.getByRole('status').last()).toContainText('Testheim');
  await page.waitForTimeout(600);

  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  const center = { x: box.width / 2, y: box.height / 2 };
  const detailBefore = await page.locator('#detail').textContent();

  await page.locator('#map').click({ button: 'right', position: center });
  const menu = page.locator('#ctxmenu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(4);
  await expect(
    menu.getByRole('menuitem').filter({ hasText: 'Koordinaten' }),
  ).toContainText('0,0');
  await expect(
    menu.getByRole('menuitem').filter({ hasText: 'Insel' }),
  ).toContainText('Test');
  expect(await page.locator('#detail').textContent()).toBe(detailBefore);

  await menu.getByRole('menuitem').filter({ hasText: 'Koordinaten' }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole('status').last()).toContainText(
    'Koordinaten kopiert',
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('0,0');

  await page.locator('#map').click({ button: 'right', position: center });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  await page.locator('#map').click({ button: 'right', position: center });
  await expect(menu).toBeVisible();
  await page.locator('#topbar').click({ position: { x: 5, y: 5 } });
  await expect(menu).toBeHidden();

  await page.locator('#map').click({ button: 'right', position: center });
  await expect(menu).toBeVisible();
  await page
    .locator('#topbar')
    .click({ button: 'right', position: { x: 5, y: 5 } });
  await expect(menu).toBeHidden();

  await page.locator('#map').click({ button: 'right', position: center });
  await expect(menu).toBeVisible();
  // neben dem Menü, das am Klickpunkt beginnt
  await page
    .locator('#map')
    .hover({ position: { x: center.x - 20, y: center.y - 20 } });
  await page.mouse.wheel(0, -120);
  await expect(menu).toBeHidden();

  await page.locator('#map').click({ button: 'right', position: center });
  await expect(menu).toBeVisible();
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei', exact: true })
    .click();
  await page.getByRole('menuitem', { name: /Karte schließen/ }).click();
  await expect(menu).toBeHidden();

  expect(errors).toEqual([]);
});

test('React-Rechts-Drag pannet ohne Kopiermenü', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });

  // Testheim per Suche ans Zentrum fliegen, damit der Drag auf einer Region
  // beginnt und der Kopiermenü-Handler grundsätzlich greifen könnte.
  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.getByRole('status').last()).toContainText('Testheim');
  await page.waitForTimeout(1_000);

  const readOffsets = () =>
    page.evaluate(() => {
      const session = JSON.parse(
        localStorage.getItem('portolan.session.v1') ?? 'null',
      );
      return session
        ? { x: session.offsetX as number, y: session.offsetY as number }
        : null;
    });
  await expect.poll(readOffsets).not.toBeNull();
  const before = await readOffsets();
  if (!before) throw new Error('Keine gespeicherte Kartenposition');

  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'right' });
  await expect(page.locator('#ctxmenu')).toBeHidden();
  await page.mouse.move(cx + 40, cy + 20, { steps: 4 });
  await page.mouse.up({ button: 'right' });

  await expect(page.locator('#ctxmenu')).toBeHidden();
  await expect.poll(readOffsets).toEqual({
    x: before.x + 40,
    y: before.y + 20,
  });
});
