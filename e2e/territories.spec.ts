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
  await expect(page.locator('#report-detail')).toContainText('erste.cr');
  await page.locator('#areatool').click();
  await page.locator('#map').click();
  await expect(page.getByLabel('Gebietsname')).toHaveValue('Gebiet 1');
  await expect.poll(book).toEqual([1, 'rim']);
  await expect(page.locator('#legendbox > h2 > button')).toHaveText(
    /Terrain · Gebiet 1/,
  );
  await page.getByRole('button', { name: 'Fläche' }).click();
  await expect.poll(book).toEqual([1, 'fill']);

  // double click on the swatch brings the territory back into the window
  const before = await page.locator('#report-detail').textContent();
  await page.locator('#map').hover();
  await page.mouse.wheel(0, -600);
  await expect
    .poll(() => page.locator('#report-detail').textContent())
    .not.toBe(before);
  const zoomed = await page.locator('#report-detail').textContent();
  await page.getByRole('button', { name: 'Gebiet 1 verschieben' }).dblclick();
  await expect
    .poll(() => page.locator('#report-detail').textContent())
    .not.toBe(zoomed);

  await page.locator('#map').click({ button: 'right' });
  await expect(page.locator('#areapanel')).toBeHidden();
  await expect(page.locator('#ctxmenu')).toBeHidden();
  await expect(page.locator('#legendbox > h2 > button')).not.toHaveText(
    /Gebiet 1/,
  );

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
  await expect(page.locator('#report-detail')).toContainText('zweite.cr');
  await page.locator('#areatool').click();
  await expect(page.getByLabel('Gebietsname')).toHaveValue('Gebiet 1');
  await expect.poll(book).toEqual([1, 'fill']);
  expect(errors).toEqual([]);
});

test('Gebiete: markierte Hexe einem zweiten Gebiet geben', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'a.cr', mimeType: 'text/plain', buffer: report() });
  await expect(page.locator('#report-detail')).toContainText('a.cr');
  await page.locator('#areatool').click();
  await page.locator('#map').click();
  await page.getByRole('button', { name: /Neues Gebiet/ }).click();
  const painted = () =>
    page.evaluate(() => {
      const all = JSON.parse(
        localStorage.getItem('portolan.territories.v1') ?? '{}',
      ) as { Eressea?: { painted: unknown[] } };
      return all.Eressea?.painted.length;
    });

  await page.locator('#selecttool').click();
  await page.locator('#map').click();
  await page
    .locator('#select-territory')
    .getByRole('button', { name: 'Gebiet 2' })
    .click();
  await expect.poll(painted).toBe(1);
  await page.getByRole('button', { name: 'Wie die Insel' }).click();
  await expect.poll(painted).toBe(0);
});

test('Gebiete: gemeinsames Gebiet aus zwei Partnern', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'karte.cr',
    mimeType: 'text/plain',
    buffer: report(),
  });
  await expect(page.locator('#report-detail')).toContainText('karte.cr');
  await page.locator('#areatool').click();
  for (let i = 0; i < 2; i++) await page.locator('#area-add').click();
  await page.locator('#area-add-joint').click();
  await page.locator('#map').click();
  await expect(page.locator('#legendbox > h2 > button')).toHaveText(
    /Gebiet \d \+ Gebiet \d/,
  );
  await expect(page.locator('#areapartners [aria-pressed="true"]')).toHaveCount(
    2,
  );
  await page.screenshot({ path: 'test-results/joint.png' });
  await page.reload();
  await page.locator('#areatool').click();
  await expect(page.getByLabel('Gebietsname')).toHaveCount(3);
});

test('Gebiete: Reihenfolge per Farbfeld ziehen', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'karte.cr',
    mimeType: 'text/plain',
    buffer: report(),
  });
  await expect(page.locator('#report-detail')).toContainText('karte.cr');
  await page.locator('#areatool').click();
  for (let i = 0; i < 3; i++) await page.locator('#area-add').click();
  const names = () =>
    page
      .getByLabel('Gebietsname')
      .evaluateAll((inputs) =>
        inputs.map((input) => (input as HTMLInputElement).value),
      );
  const handle = (n: number) =>
    page.getByRole('button', { name: `Gebiet ${n} verschieben` });

  const from = (await handle(3).boundingBox())!;
  const to = (await handle(1).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  await expect.poll(names).toEqual(['Gebiet 3', 'Gebiet 1', 'Gebiet 2']);

  // the keyboard: pick up, move, drop; Esc cancels and keeps the tool open
  const step = async (key: string) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(250); // dnd-kit measures between the steps
  };
  await handle(3).focus();
  for (const key of ['Space', 'ArrowDown', 'Space']) await step(key);
  await expect.poll(names).toEqual(['Gebiet 1', 'Gebiet 3', 'Gebiet 2']);
  for (const key of ['Space', 'ArrowDown', 'Escape']) await step(key);
  expect(await names()).toEqual(['Gebiet 1', 'Gebiet 3', 'Gebiet 2']);
  await expect(page.locator('#areapanel')).toBeVisible();
});

test('Gebiete: Shift+Ziehen umrandet, im Gebiet begonnen nimmt es weg', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'l.cr', mimeType: 'text/plain', buffer: report() });
  await expect(page.locator('#report-detail')).toContainText('l.cr');
  await page.locator('#areatool').click();
  const book = () =>
    page.evaluate(() => {
      const all = JSON.parse(
        localStorage.getItem('portolan.territories.v1') ?? '{}',
      ) as { Eressea?: { islands: unknown[]; painted: { group: string }[] } };
      const t = all.Eressea;
      return t && [t.islands.length, t.painted.length];
    });
  const map = (await page.locator('#map').boundingBox())!;
  // round the whole map, starting in a corner outside every territory
  const around = async () => {
    const [x0, y0] = [map.x + 4, map.y + 4];
    const [x1, y1] = [map.x + map.width - 4, map.y + map.height - 4];
    await page.keyboard.down('Shift');
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (const [x, y] of [
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as const)
      await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
  };
  await around();
  await expect.poll(async () => (await book())?.[0]).toBe(1);

  // starting on the territory takes away
  await page.keyboard.down('Shift');
  await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2);
  await page.mouse.down();
  for (const [x, y] of [
    [map.width - 4, map.height / 2],
    [map.width - 4, map.height - 4],
    [map.width / 2, map.height - 4],
  ] as const)
    await page.mouse.move(map.x + x, map.y + y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await book())?.[1]).toBeGreaterThan(0);
});
