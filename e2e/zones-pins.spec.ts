import { resolve } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

async function openTiny(page: Page): Promise<void> {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
}

async function center(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte hat keine Bounding Box');
  return {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  };
}

test('React-Werkzeug-Panels erscheinen oben rechts über der Karte', async ({
  page,
}) => {
  await openTiny(page);

  for (const [tool, panel] of [
    ['#zonetool', '#zonepanel'],
    ['#pintool', '#pinpanel'],
    ['#selecttool', '#selectpanel'],
  ] as const) {
    await page.locator(tool).click();
    const overlay = page.locator(`#canvaswrap > ${panel}`);
    await expect(overlay).toBeVisible();
    await expect(overlay).toHaveCSS('position', 'absolute');
    await expect(overlay).toHaveCSS('top', '12px');
    await expect(overlay).toHaveCSS('right', '12px');
    await expect(overlay).toHaveCSS('width', '240px');
    await expect(page.locator(`aside ${panel}`)).toHaveCount(0);
  }
});

test('React-Zonen und Pins: zeichnen, beschriften und nach Reload behalten', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);
  const { x, y } = await center(page);

  await page.locator('#zonetool').click();
  await expect(page.locator('#zonepanel')).toBeVisible();
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#zonecount')).toHaveText('');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelabel')).toBeFocused();
  await page.locator('#zonelabel').fill('Leuchtfeuer');
  await expect(page.locator('#zonelist')).toContainText('Leuchtfeuer');
  await expect(page.locator('#legendbox > h2 > button')).toHaveText(
    /Terrain · Leuchtfeuer/,
  );

  const cursorOf = () =>
    page.locator('#map').evaluate((element) => element.style.cursor);
  await page.mouse.move(x + 2, y + 2);
  await expect.poll(cursorOf).toBe('grab');
  await page.mouse.move(x + 40, y);
  await expect.poll(cursorOf).toBe('');
  await page.mouse.move(x + 240, y + 120);
  await expect.poll(cursorOf).toBe('');

  await page.locator('#pintool').click();
  await expect(page.locator('#pintool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#zonepanel')).toBeHidden();
  await expect(page.locator('#pinpanel')).toBeVisible();
  await expect(page.locator('#legendbox > h2 > button')).not.toHaveText(
    /Leuchtfeuer/,
  );
  await page.mouse.click(x + 120, y + 60);
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await expect(page.locator('#pinlabel')).toBeFocused();
  await page.locator('#pinlabel').fill('Fähre');
  await expect(page.locator('#pinlist')).toContainText('Fähre');

  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelist')).toContainText('Leuchtfeuer');
  await page.locator('#pintool').click();
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await expect(page.locator('#pinlist')).toContainText('Fähre');

  expect(errors).toEqual([]);
});

test('React-Auswahl wird zur Zone; ENTF löscht nur leere Beschriftungen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);
  const { x, y } = await center(page);

  await page.locator('#selecttool').click();
  await page.locator('#select-all').click();
  await expect(page.locator('#selectcount')).toHaveText('6 markiert');
  await page.locator('#select-to-zone').click();
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#zonepanel')).toBeVisible();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#selectcount')).toHaveText('');
  await expect(page.locator('#zonelabel')).toBeFocused();

  // ENTF löscht auch eine frisch erzeugte, noch unbeschriftete Zone, während
  // das Beschriftungsfeld den Fokus hat.
  await page.keyboard.press('Delete');
  await expect(page.locator('#zonecount')).toHaveText('');
  await expect(page.locator('footer [role="status"]')).toContainText(
    'Zone gelöscht',
  );

  // Gegenprobe mit einer neuen Zone: Ein vorhandener Text wird editiert,
  // nicht gelöscht.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelabel')).toBeFocused();
  await page.locator('#zonelabel').fill('Beobachtung');
  await page.keyboard.press('Delete');
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelist')).toContainText('Beobachtung');
  await page.locator('#zonelabel').fill('');
  await page.keyboard.press('Delete');
  await expect(page.locator('#zonecount')).toHaveText('');
  await expect(page.locator('footer [role="status"]')).toContainText(
    'Zone gelöscht',
  );

  await page.locator('#pintool').click();
  await page.mouse.click(x + 120, y + 60);
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await expect(page.locator('#pinlabel')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(page.locator('#pincount')).toHaveText('');
  await expect(page.locator('footer [role="status"]')).toContainText(
    'Pin gelöscht',
  );

  expect(errors).toEqual([]);
});

test('React-Auswahl-zu-Zone bleibt nach einem Reload erhalten', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#selecttool').click();
  await page.locator('#select-all').click();
  await page.locator('#select-to-zone').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');

  // Report- und Session-Save laufen debounced; vor dem Reload abwarten.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  expect(errors).toEqual([]);
});

test('Rechtsklick aufs Werkzeug blendet Zonen und Pins aus, ohne ihre Listen zu löschen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);
  const { x, y } = await center(page);
  const cursorOf = () =>
    page.locator('#map').evaluate((element) => element.style.cursor);
  const toggle = (tool: string) =>
    page.locator(tool).click({ button: 'right' });
  const off = (tool: string) => page.locator(`${tool} [data-hidden-overlay]`);

  await page.locator('#zonetool').click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await page.mouse.move(x + 2, y + 2);
  await expect.poll(cursorOf).toBe('grab');

  // Zonen aus: weder Zeichnen noch Cursor-Affordanz bleiben sichtbar.
  await toggle('#zonetool');
  await expect(off('#zonetool')).toBeVisible();
  await page.mouse.move(x + 240, y + 120);
  await page.mouse.move(x + 2, y + 2);
  await expect.poll(cursorOf).toBe('');

  // Das Werkzeug wurde dabei verlassen; es zu wählen blendet wieder ein.
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.locator('#zonetool').click();
  await expect(off('#zonetool')).toHaveCount(0);
  await page.mouse.move(x + 240, y + 120);
  await page.mouse.move(x + 2, y + 2);
  await expect.poll(cursorOf).toBe('grab');

  await page.locator('#pintool').click();
  await page.mouse.click(x + 120, y + 60);
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await page.mouse.move(x + 240, y + 120);
  await page.mouse.move(x + 120, y + 60);
  await expect.poll(cursorOf).toBe('grab');

  // Pins analog aus und sofort ohne Grab-Cursor.
  await toggle('#pintool');
  await expect(off('#pintool')).toBeVisible();
  await page.mouse.move(x + 240, y + 120);
  await page.mouse.move(x + 120, y + 60);
  await expect.poll(cursorOf).toBe('');

  // Beide Schalter bleiben nach dem Reload aus; die Bücher bleiben unverändert.
  await toggle('#zonetool');
  await expect(off('#zonetool')).toBeVisible();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
  await expect(off('#zonetool')).toBeVisible();
  await expect(off('#pintool')).toBeVisible();

  // Shift+Taste tut dasselbe; ein gewähltes Werkzeug blendet wieder ein
  await page.locator('#map').hover();
  await page.keyboard.press('Shift+Z');
  await expect(off('#zonetool')).toHaveCount(0);
  await page.keyboard.press('Shift+Z');
  await expect(off('#zonetool')).toBeVisible();

  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await page.locator('#pintool').click();
  await expect(page.locator('#pincount')).toHaveText('1 Pin');

  expect(errors).toEqual([]);
});

test('React-Zonen: Körper-Drag, Auswahl und Verschieben', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);
  const { x, y } = await center(page);
  const drag = async (x0: number, y0: number, x1: number, y1: number) => {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps: 5 });
    await page.mouse.up();
  };
  const centers = async (): Promise<{ x: number; y: number }[]> =>
    page.evaluate(() => {
      const raw = localStorage.getItem('portolan.user-zones.v1');
      if (raw === null) return [];
      const book = JSON.parse(raw) as Record<
        string,
        { shape: { kind: string; center?: { x: number; y: number } } }[]
      >;
      return Object.values(book).flatMap((zones) =>
        zones.map((zone) => zone.shape.center ?? { x: NaN, y: NaN }),
      );
    });

  await page.locator('#zonetool').click();
  await drag(x, y, x + 80, y);
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');

  await page.mouse.click(x + 40, y);
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelabel')).toBeFocused();

  await drag(x + 40, y, x + 40, y + 50);
  await expect(page.locator('#zonecount')).toHaveText('2 Zonen');
  const before = await centers();
  expect(before).toHaveLength(2);

  await drag(x + 40, y, x + 100, y + 60);
  await expect(page.locator('#zonecount')).toHaveText('2 Zonen');
  const after = await centers();
  expect(after).toHaveLength(2);
  expect(after[1]).not.toEqual(before[1]);
  expect(after[0]).toEqual(before[0]);
  expect(errors).toEqual([]);
});

test('React-Zonen: Randgriff ändert Radius und bleibt nach Reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);
  const { x, y } = await center(page);
  const cursor = async (): Promise<string> =>
    page.locator('#map').evaluate((element) => element.style.cursor);
  const radiusInList = async (): Promise<number> => {
    const text =
      (await page.locator('#zonelist > div').first().textContent()) ?? '';
    const match = /Radius (\d+)/.exec(text);
    return match === null ? -1 : Number(match[1]);
  };
  const findHandle = async (): Promise<number> => {
    for (let dx = 8; dx <= 480; dx += 8) {
      await page.mouse.move(x + dx, y);
      if ((await cursor()) === 'ew-resize') return x + dx;
    }
    return -1;
  };

  await page.locator('#zonetool').click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 70, y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  const initial = await radiusInList();
  expect(initial).toBeGreaterThanOrEqual(1);

  const handle = await findHandle();
  expect(handle).toBeGreaterThan(0);
  await page.mouse.move(handle, y);
  await page.mouse.down();
  await page.mouse.move(handle + 150, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(radiusInList).toBeGreaterThan(initial);

  const handle2 = await findHandle();
  expect(handle2).toBeGreaterThan(0);
  await page.mouse.move(handle2, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(radiusInList).toBe(0);

  await page.reload();
  await expect(page.locator('#report-detail')).toContainText('tiny.cr', {
    timeout: 15_000,
  });
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect.poll(radiusInList).toBe(0);
  expect(errors).toEqual([]);
});

test('React-Pins: Auswahl, Beschriftung und Cursor-Affordanz', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);
  const { x, y } = await center(page);
  const cursorOf = async (): Promise<string> =>
    page.locator('#map').evaluate((element) => element.style.cursor);

  await page.locator('#pintool').click();
  await page.mouse.click(x, y);
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await expect(page.locator('#pinlabel')).toBeFocused();
  await page.locator('#pinlabel').fill('Fähre');

  await page.mouse.click(x + 120, y + 60);
  await expect(page.locator('#pincount')).toHaveText('2 Pins');
  await expect(page.locator('#pinlabel')).toHaveValue('');
  await page.mouse.click(x, y);
  await expect(page.locator('#pinlabel')).toHaveValue('Fähre');
  await expect(page.locator('#pinlist > div').first()).toHaveClass(
    /(^|\s)bg-control(\s|$)/,
  );

  await page.mouse.move(x + 240, y + 120);
  await expect.poll(cursorOf).toBe('');
  await page.mouse.move(x, y);
  await expect.poll(cursorOf).toBe('grab');
  await page.mouse.down();
  await expect.poll(cursorOf).toBe('grabbing');
  await page.mouse.up();
  await expect.poll(cursorOf).toBe('grab');
  expect(errors).toEqual([]);
});

test('React-Overlays: Rechtsklick beendet Werkzeug, Label ausgenommen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);
  const { x, y } = await center(page);

  await page.locator('#zonetool').click();
  await expect(page.locator('#zonepanel')).toBeVisible();
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.locator('#zonepanel p').click({ button: 'right' });
  await expect(page.locator('#zonepanel')).toBeHidden();
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  await page.locator('#zonetool').click();
  await expect(page.locator('#zonepanel')).toBeVisible();
  await page.mouse.click(x, y, { button: 'right' });
  await expect(page.locator('#zonepanel')).toBeHidden();

  await page.locator('#pintool').click();
  await expect(page.locator('#pinpanel')).toBeVisible();
  await page.locator('#pinpanel p').click({ button: 'right' });
  await expect(page.locator('#pinpanel')).toBeHidden();
  await expect(page.locator('#pintool')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  await page.locator('#pintool').click();
  await expect(page.locator('#pinpanel')).toBeVisible();
  await page.locator('#pinlabel').click({ button: 'right' });
  await expect(page.locator('#pinpanel')).toBeVisible();
  await expect(page.locator('#pintool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(errors).toEqual([]);
});

test('Rechts-Drag verschiebt die Karte, ohne das Werkzeug zu beenden', async ({
  page,
}) => {
  await openTiny(page);
  const { x, y } = await center(page);
  const offset = () =>
    page.evaluate(
      () =>
        (
          JSON.parse(localStorage.getItem('portolan.session.v1') ?? '{}') as {
            offsetX?: number;
          }
        ).offsetX,
    );

  for (const tool of ['select', 'zone', 'pin', 'area']) {
    await page.locator(`#${tool}tool`).click();
    await expect.poll(offset).toBeDefined();
    const before = await offset();
    await page.mouse.move(x, y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(x + 60, y, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    await expect.poll(offset).toBe(before! + 60);
    await expect(page.locator(`#${tool}panel`)).toBeVisible();

    await page.mouse.click(x, y, { button: 'right' });
    await expect(page.locator(`#${tool}panel`)).toBeHidden();
  }
});
