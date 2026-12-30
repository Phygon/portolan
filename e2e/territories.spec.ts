import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// a block of land, big enough to be under the middle of the canvas
const report = (): Buffer => {
  let cr = 'VERSION 69\n"UTF-8";charset\n"Eressea";Spiel\n1;Runde\n';
  for (let y = -3; y <= 3; y++)
    for (let x = -3; x <= 3; x++)
      cr += `REGION ${x - Math.floor(y / 2)} ${y}\n"Ebene";Terrain\n`;
  return Buffer.from(cr);
};

test('Gebiete: Insel zuordnen, Rechtsklick beendet, bleibt in der nächsten Runde', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const open = (name: string) =>
    page
      .locator('input[type="file"]')
      .setInputFiles({ name, mimeType: 'text/plain', buffer: report() });
  const book = () =>
    page.evaluate(() => {
      const all = JSON.parse(
        localStorage.getItem('portolan.territories.v1') ?? '{}',
      ) as { Eressea?: { islands: unknown[]; mode: string } };
      return [all.Eressea?.islands.length, all.Eressea?.mode];
    });

  await page.goto('/');
  await open('erste.cr');
  await expect(page.locator('aside')).toContainText('erste.cr');
  await page.locator('#areatool').click();
  await page.locator('#map').click();
  await expect(page.getByLabel('Gebietsname')).toHaveValue('Gebiet 1');
  await expect.poll(book).toEqual([1, 'rim']);
  await page.getByRole('button', { name: 'Fläche' }).click();
  await expect.poll(book).toEqual([1, 'fill']);

  await page.locator('#map').click({ button: 'right' });
  await expect(page.locator('#areapanel')).toBeHidden();
  await expect(page.locator('#ctxmenu')).toBeHidden();

  // the PNG has its own choice, and says in its metadata what it holds
  const exported = async (toggle = false): Promise<boolean> => {
    await page
      .getByRole('menubar')
      .getByRole('menuitem', { name: 'Datei', exact: true })
      .click();
    await page.getByRole('menuitem', { name: /PNG exportieren/ }).click();
    if (toggle) await page.locator('#pngterritories').click();
    const download = page.waitForEvent('download');
    await page.locator('#pngsave').click();
    const bytes = readFileSync(await (await download).path());
    return bytes.includes(Buffer.from('Territories'));
  };
  expect(await exported()).toBe(true);
  expect(await exported(true)).toBe(false);

  await open('zweite.cr');
  await expect(page.locator('aside')).toContainText('zweite.cr');
  await page.locator('#areatool').click();
  await expect(page.getByLabel('Gebietsname')).toHaveValue('Gebiet 1');
  await expect.poll(book).toEqual([1, 'fill']);
  expect(errors).toEqual([]);
});
