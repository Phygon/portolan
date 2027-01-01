import { expect, type Page, test } from '@playwright/test';

/** Sechs Ebenen in einer Reihe. */
async function openRow(page: Page): Promise<void> {
  let cr = 'VERSION 69\n"UTF-8";charset\n"Eressea";Spiel\n1;Runde\n';
  for (let x = -3; x <= 2; x++) cr += `REGION ${x} 0\n"Ebene";Terrain\n`;
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'reihe.cr',
    mimeType: 'text/plain',
    buffer: Buffer.from(cr),
  });
  await expect(page.locator('#loadedmap')).toBeVisible();
  await page.getByRole('button', { name: 'Auf 100 % zoomen' }).click();
  await page.waitForTimeout(500);
}

/** Klick auf das Hex `steps` Felder östlich der Kartenmitte. */
async function clickHex(
  page: Page,
  steps: number,
  modifiers?: 'Shift',
): Promise<void> {
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  if (modifiers) await page.keyboard.down(modifiers);
  await page.mouse.click(
    box.x + box.width / 2 + steps * 64,
    box.y + box.height / 2,
  );
  if (modifiers) await page.keyboard.up(modifiers);
}

test('Routen-Werkzeug: Ziele klicken, zurücknehmen und ausblenden', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openRow(page);
  const input = page.locator('#routeinput');
  const tool = page.locator('#routetool');
  const undo = page.locator('#routeundo');

  await tool.click();
  await expect(page.locator('#routepanel')).toBeVisible();
  await clickHex(page, -2);
  await clickHex(page, -1);
  await expect(input).toHaveValue('ROUTE O ');
  await clickHex(page, 1);
  await expect(input).toHaveValue('ROUTE O O O ');
  // Klick aufs Ende: Pause
  await clickHex(page, 1);
  await expect(input).toHaveValue('ROUTE O O O P');

  await undo.click();
  await expect(input).toHaveValue('ROUTE O O O ');
  await page.keyboard.press('Control+z');
  await expect(input).toHaveValue('ROUTE O ');

  await tool.click({ button: 'right' });
  await expect(tool).toHaveAttribute('aria-pressed', 'false');
  await expect(tool.locator('[data-hidden-overlay]')).toBeVisible();

  // Shift-Klick startet die Route wieder im Werkzeug
  await clickHex(page, 2, 'Shift');
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await expect(tool.locator('[data-hidden-overlay]')).toHaveCount(0);
  await expect(input).toHaveValue('ROUTE O O O O ');

  await page.locator('#routeclear').click();
  await expect(input).toHaveValue('');
  await expect(page.locator('#routeclear')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('Routen-Werkzeug: die Wegart rechnet das letzte Ziel neu', async ({
  page,
}) => {
  await openRow(page);
  await page.locator('#routetool').click();
  await clickHex(page, -2);
  await clickHex(page, 0);
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE O O ');

  const panel = page.locator('#routepanel');
  await panel.getByRole('button', { name: 'See', exact: true }).click();
  // der Seeweg führt außen herum durch die unbekannten (leeren) Felder
  await expect(page.locator('#status')).toContainText('Seeweg: 3 Hex');
  await expect(page.locator('#routeinput')).not.toHaveValue('ROUTE O O ');
  await panel.getByRole('button', { name: 'Land', exact: true }).click();
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE O O ');
  await expect(
    panel.getByRole('button', { name: 'An der Küste' }),
  ).toBeDisabled();
});

test('Routen-Werkzeug: beim Verlassen verschwindet die Vorschau', async ({
  page,
}) => {
  await openRow(page);
  await page.locator('#routetool').click();
  await clickHex(page, -2);
  await expect(page.locator('#routetool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  await page.mouse.move(box.x + box.width / 2 + 64, box.y + box.height / 2);
  await expect(page.locator('#status')).toContainText('Landweg 3 Hex');
  await page.mouse.click(box.x + box.width / 2 + 64, box.y + box.height / 2, {
    button: 'right',
  });
  await expect(page.locator('#routepanel')).toBeHidden();
  await expect(page.locator('#status')).not.toContainText('Landweg');
});

test('Shift-Vorschau: nicht, solange ein anderes Werkzeug Shift braucht', async ({
  page,
}) => {
  await openRow(page);
  await clickHex(page, -2);
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  const y = box.y + box.height / 2;
  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + box.width / 2 + 64, y);
  await expect(page.locator('#status')).toContainText('Landweg 3 Hex');
  await page.keyboard.up('Shift');

  await page.locator('#areatool').click();
  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + box.width / 2 + 128, y);
  await expect(page.locator('#status')).not.toContainText('Landweg');
  await page.keyboard.up('Shift');
});

test('Routen-Werkzeug: das Schiff legt nur von seiner Küste ab', async ({
  page,
}) => {
  const cr =
    'VERSION 69\n"UTF-8";charset\n"Eressea";Spiel\n1;Runde\n' +
    'REGION -2 0\n"Ozean";Terrain\nREGION 0 0\n"Ebene";Terrain\nSCHIFF 1\n"Karavelle";Typ\n3;Kueste\nREGION 2 0\n"Ozean";Terrain\n';
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'kueste.cr',
    mimeType: 'text/plain',
    buffer: Buffer.from(cr),
  });
  await expect(page.locator('#loadedmap')).toBeVisible();
  await page.getByRole('button', { name: 'Auf 100 % zoomen' }).click();
  await page.waitForTimeout(500);
  await page.locator('#routetool').click();
  await clickHex(page, 0);
  const departure = page.locator('#shipdeparture');
  await expect(departure).toHaveText('Ablegen: O, SO, SW');
  await expect(page.locator('#shipplace')).toHaveText('Region (0, 0)');
  await clickHex(page, -2);
  await expect(page.locator('#routeinput')).toHaveValue(/^ROUTE SW /);

  await page.locator('#routeundo').click();
  // Klick ins Feld: die Mitte der Knopffläche gehört „alle“
  const no = page
    .locator('#routepanel')
    .getByRole('button', { name: 'NO', exact: true });
  const wedge = await no.boundingBox();
  if (!wedge) throw new Error('Küstenfeld hat keine Bounding Box');
  await page.mouse.click(
    wedge.x + wedge.width * 0.68,
    wedge.y + wedge.height * 0.22,
  );
  await expect(departure).toHaveText('Ablegen: NW, NO, O');
  await page
    .locator('#routepanel')
    .getByRole('button', { name: 'alle' })
    .click();
  await expect(departure).toHaveText('Ablegen: jede Richtung');
  const boat = page.getByRole('button', { name: 'Boot', exact: true });
  await boat.click();
  await expect(boat).toHaveAttribute('aria-pressed', 'true');
  await boat.click();
  await expect(boat).toHaveAttribute('aria-pressed', 'false');
  await clickHex(page, -2);
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE W W ');
});

test('Routen-Werkzeug: Ansehen verschiebt die Route nicht', async ({
  page,
}) => {
  await openRow(page);
  const input = page.locator('#routeinput');
  await page.locator('#routetool').click();
  await clickHex(page, -2);
  await clickHex(page, -1);
  await expect(input).toHaveValue('ROUTE O ');
  await page.locator('#routetool').click();

  await clickHex(page, 2);
  await expect(page.locator('#routelab')).toHaveText('1 Region');
  // Shift-Klick hängt am Ende der Route an, nicht an der Auswahl
  await clickHex(page, 0, 'Shift');
  await expect(input).toHaveValue('ROUTE O O ');

  // die Sitzung wird verzögert gespeichert
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('portolan.session.v1')),
    )
    .toContain('ROUTE O O');
  await page.reload();
  await expect(page.locator('#loadedmap')).toBeVisible();
  await expect(input).toHaveValue('ROUTE O O ');
  await expect(page.locator('#routelab')).toHaveText('2 Regionen');

  // Enter schließt ab und wählt das Ziel
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect(page.getByRole('complementary')).toContainText('(0, 0)');
});
