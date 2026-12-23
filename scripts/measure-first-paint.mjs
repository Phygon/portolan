// Messung: Long Tasks beim Laden (Parse-Pfad) und beim IDB-Restore.
// Die Default-Fixture test/fixtures/real/OCR.cr existiert nur lokal (gitignored).
// nutzung: node scripts/measure-first-paint.mjs [fixture]

import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const fixture = resolve(process.argv[2] ?? 'test/fixtures/real/OCR.cr');
const base = process.env.BASE ?? 'http://localhost:5001';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

await page.addInitScript(() => {
  window.__longtasks = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      window.__longtasks.push({ start: e.startTime, dur: e.duration });
  }).observe({ type: 'longtask', buffered: true });
});

const run = async (label) => {
  const t0 = Date.now();
  await page.goto(base);
  await page.locator('#file').setInputFiles(fixture);
  await page.waitForFunction(
    () => document.querySelector('#status')?.textContent?.includes('Regionen'),
    { timeout: 30_000 },
  );
  const wall = Date.now() - t0;
  // erste long tasks nach dem Parsen: Zeichnen
  const tasks = await page.evaluate(() => {
    const s = document.querySelector('#status')?.textContent ?? '';
    return { status: s, tasks: window.__longtasks };
  });
  console.log(`\n=== ${label} ===`);
  console.log(`status: ${tasks.status}`);
  console.log(`Wandzeit bis „Regionen": ${wall} ms`);
  for (const t of tasks.tasks)
    console.log(
      `  longtask @ ${t.start.toFixed(0)} ms, ${t.dur.toFixed(0)} ms`,
    );
  return tasks.tasks;
};

// Pfad 1: Datei-Picker → Worker-Parse → Paint
await run('Parse-Pfad (erstes Laden)');

// Pfad 2: Reload → IDB-Restore (Binär) → Paint
const restoreTasks = await run('Restore-Pfad (IDB, Binär)');

const total = restoreTasks.reduce((a, t) => a + t.dur, 0);
console.log(`\nRestore: Summe longtasks ${total.toFixed(0)} ms`);

await browser.close();
