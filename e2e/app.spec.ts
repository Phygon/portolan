import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Smoke-Test: Die App lädt, eine kleine CR-Datei geht durch Parser → Worker →
// Karte, und nichts wirft uncaught im Konsolen-Log.
test('lädt eine CR-Datei und rendert die Karte', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('portolan · Eressea-Kartenansicht');
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(page.locator('#forget')).toBeDisabled();
  // Lucide hat die <i data-lucide>-Platzhalter in SVGs getauscht.
  await expect(page.locator('#topbar svg.lucide').first()).toBeVisible();
  expect(
    await page.locator('i[data-lucide]').count(),
    'Platzhalter übrig',
  ).toBe(0);

  // tiny.cr über den Datei-Picker laden (derselbe Pfad wie der Drop).
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));

  // Nach dem Parsen: Status nennt Regionen, „Karte verwerfen" wird aktiviert.
  await expect(page.locator('#status')).toContainText('Regionen', {
    timeout: 15_000,
  });
  await expect(page.locator('#forget')).toBeEnabled();

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('PNG-Export-Dialog wählt Zoom und Optionen und speichert', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#exportpng').click();
  const dlg = page.locator('#pngdlg');
  await expect(dlg).toBeVisible();
  // Ohne gewählte Insel ist der Insel-Scope deaktiviert, die Karte exportiert.
  await expect(page.locator('#pngscope option[name=island]')).toBeDisabled();
  await expect(page.locator('#pngsize')).toContainText('ganze Karte');
  await expect(page.locator('#pngsize')).toContainText('px/Hex');

  // Eine feste Zoomstufe ändert die angesagte Größe.
  const auto = await page.locator('#pngsize').textContent();
  await page.locator('#pngzoom').selectOption('16');
  await expect(page.locator('#pngsize')).not.toHaveText(auto!);
  await expect(page.locator('#pngsize')).toContainText('16 px/Hex');

  // Speichern lädt eine PNG-Datei herunter und schließt den Dialog.
  const download = page.waitForEvent('download');
  await page.locator('#pngsave').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.png$/);

  // Die Datei trägt unsere Metadaten-Chunks: Software, Comment, sRGB.
  const png = readFileSync((await file.path())!);
  expect(png.includes(Buffer.from('sRGB'))).toBe(true);
  expect(png.includes(Buffer.from('Software'))).toBe(true);
  const comment = png.subarray(
    png.indexOf(Buffer.from('Comment')) + 8,
    png.indexOf(Buffer.from('Comment')) + 200,
  );
  expect(comment.includes(Buffer.from('Full plane'))).toBe(true);
  expect(comment.includes(Buffer.from('Terrain images'))).toBe(true);
  // Ohne CR-Name im Comment.
  expect(comment.includes(Buffer.from('tiny.cr'))).toBe(false);
  await expect(dlg).toBeHidden();
  await expect(page.locator('#status')).toContainText('PNG gespeichert', {
    timeout: 15_000,
  });
});

test('verwirft die Karte wieder', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#forget').click();
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(page.locator('#forget')).toBeDisabled();
});
