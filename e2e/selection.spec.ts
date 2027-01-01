import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

test('React-Auswahl: Panel, Drag, Ebenen und PNG-Bereich', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });

  const tool = page.locator('#selecttool');
  const panel = page.locator('#selectpanel');
  const count = page.locator('#selectcount');
  await expect(tool).toBeEnabled();
  await expect(panel).toBeHidden();
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await expect(panel).toBeVisible();
  await expect(count).toHaveText('');

  // Das aktive Werkzeug ist auch sichtbar: Rahmen und Icon tragen den Akzent.
  const color = (id: string) =>
    page
      .locator(id)
      .evaluate((element) => getComputedStyle(element).borderTopColor);
  expect(await color('#selecttool')).not.toBe(await color('#zonetool'));
  await expect(page.locator('#select-extend')).toBeDisabled();
  await expect(page.locator('#select-expand-islands')).toBeDisabled();
  await expect(page.locator('#select-to-zone')).toHaveCount(1);
  await expect(page.locator('#select-to-zone')).toBeDisabled();

  // tiny.cr hat sechs Regionen auf Ebene 0; die Legende folgt der Auswahl.
  const firstButton = page.locator('#select-all');
  const firstButtonBox = await firstButton.boundingBox();
  if (!firstButtonBox) throw new Error('Auswahl-Schaltfläche nicht messbar');
  await firstButton.click();
  await expect(count).toHaveText('6 markiert');
  const selectedButtonBox = await firstButton.boundingBox();
  if (!selectedButtonBox) throw new Error('Auswahl-Schaltfläche nicht messbar');
  expect(selectedButtonBox.y).toBe(firstButtonBox.y);
  await expect(page.locator('#select-to-zone')).toBeEnabled();
  await expect(page.locator('#legendbox > h2 > button')).toHaveText(
    'Terrain · Auswahl (6 Hex)',
  );
  await page.locator('#select-invert').click();
  await expect(count).toHaveText('');

  // Der PNG-Dialog liest dieselbe Auswahl und bietet sie als Bereich an.
  await page.locator('#select-all').click();
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei', exact: true })
    .click();
  await page.getByRole('menuitem', { name: /PNG exportieren/ }).click();
  await expect(page.locator('#pngdlg')).toBeVisible();
  await page.locator('#pngscope').click();
  await expect(
    page.getByRole('option', { name: 'markierte Regionen', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('option', { name: 'markierte Regionen', exact: true })
    .click();
  await expect(page.locator('#pngsize')).toContainText('Auswahl');
  await page.locator('#pngcancel').click();
  await expect(page.locator('#pngdlg')).toBeHidden();

  await page.locator('#select-none').click();
  await expect(count).toHaveText('');

  // Eine Serpentine über den Canvas malt die wenigen Regionen von tiny.cr.
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  const left = box.x + box.width * 0.05;
  const right = box.x + box.width * 0.95;
  const top = box.y + box.height * 0.1;
  const bottom = box.y + box.height * 0.9;
  await page.mouse.move(left, top);
  await page.mouse.down();
  for (let row = 0; row < 6; row++) {
    const y = top + ((bottom - top) * row) / 5;
    await page.mouse.move(row % 2 === 0 ? right : left, y, { steps: 20 });
  }
  await page.mouse.up();
  await expect(count).toHaveText(/\d+ markiert/);

  // Der Ebenenwechsel leert die flüchtige Auswahl, nicht das aktive Werkzeug.
  await page.locator('#plane-select').click();
  await page.getByRole('option', { name: 'Ebene 1', exact: true }).click();
  await expect(count).toHaveText('');
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#select-all').click();
  await expect(count).toHaveText('1 markiert');
  await page.locator('#plane-select').click();
  await page.getByRole('option', { name: 'Ebene 0', exact: true }).click();
  await expect(count).toHaveText('');

  // Esc beendet nur das Werkzeug; die Auswahl bleibt erhalten.
  await page.locator('#select-all').click();
  await expect(count).toHaveText('6 markiert');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(tool).toHaveAttribute('aria-pressed', 'false');
  await tool.click();
  await expect(count).toHaveText('6 markiert');

  // Rechtsklick auf das Panel beendet ebenfalls nur das Werkzeug.
  await panel.click({ button: 'right' });
  await expect(panel).toBeHidden();
  await expect(tool).toHaveAttribute('aria-pressed', 'false');

  expect(errors).toEqual([]);
});
