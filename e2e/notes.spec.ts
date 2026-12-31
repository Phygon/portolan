import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

// one island of 7 × 7, seen from an origin `shift` to the west
const report = (turn: number, shift: number): Buffer => {
  let cr = `VERSION 69\n"UTF-8";charset\n"Eressea";Spiel\n${turn};Runde\n`;
  for (let y = -3; y <= 3; y++)
    for (let x = -3; x <= 3; x++) {
      const at = x - Math.floor(y / 2);
      cr += `REGION ${at + shift} ${y}\n${(y + 9) * 100 + at + 9};id\n"Ebene";Terrain\n`;
    }
  return Buffer.from(cr);
};

async function menu(page: Page, name: RegExp): Promise<void> {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Datei', exact: true })
    .click();
  await page.getByRole('menuitem', { name }).click();
}

/** Open the island tool (it survives a new report) and click the middle. */
async function pickIsland(page: Page): Promise<void> {
  if (await page.locator('#islandpanel').isHidden())
    await page.locator('#islandtool').click();
  await page.locator('#map').click();
}

test('Notizen: Inselname bleibt in der nächsten Runde und geht an Verbündete', async ({
  page,
  browser,
}) => {
  const open = (target: Page, name: string, buffer: Buffer) =>
    target
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name, mimeType: 'text/plain', buffer });

  await page.goto('/');
  await open(page, 'eins.cr', report(1, 0));
  await expect(page.locator('#report-detail')).toContainText('eins.cr');
  await pickIsland(page);
  await page.locator('#islandname').fill('Aldoran');
  await page.locator('#islandname').press('Enter');

  await open(page, 'zwei.cr', report(2, 0));
  await expect(page.locator('#report-detail')).toContainText('zwei.cr');
  await pickIsland(page);
  await expect(page.locator('#islandname')).toHaveValue('Aldoran');

  await menu(page, /Notizen exportieren/);
  const download = page.waitForEvent('download');
  await page.locator('#notesrun').click();
  const file = readFileSync(await (await download).path());

  const context = await browser.newContext();
  const ally = await context.newPage();
  await ally.goto('/');
  await open(ally, 'ally.cr', report(2, 40));
  await expect(ally.locator('#report-detail')).toContainText('ally.cr');
  await menu(ally, /Notizen importieren/);
  await ally.locator('#notesfile').setInputFiles({
    name: 'notizen.json',
    mimeType: 'application/json',
    buffer: file,
  });
  await expect(ally.locator('#notesinfo')).toContainText('1 neu');
  await ally.locator('#notesrun').click();
  await pickIsland(ally);
  await expect(ally.locator('#islandname')).toHaveValue('Aldoran');
  await context.close();
});
