// CPU-Profil des Restore-Pfads: aggregierte Self-Time pro Funktion.
// Die Default-Fixture test/fixtures/real/OCR.cr existiert nur lokal (gitignored).

import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const fixture = resolve('test/fixtures/real/OCR.cr');
const base = process.env.BASE ?? 'http://localhost:5001';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(base);
await page.locator('#file').setInputFiles(fixture);
await page.waitForFunction(
  () => document.querySelector('#status')?.textContent?.includes('Regionen'),
  { timeout: 30_000 },
);
// IDB-Binary ist jetzt gespeichert → Reload = Restore-Pfad
await new Promise((r) => setTimeout(r, 2000));

const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
await cdp.send('Profiler.start');
await page.reload();
try {
  await page.waitForFunction(
    () => document.querySelector('#status')?.textContent?.includes('Regionen'),
    { timeout: 30_000 },
  );
} catch {
  console.log('timeout, status:', await page.locator('#status').textContent());
  throw new Error('restore did not finish under profiler');
}
await new Promise((r) => setTimeout(r, 4000)); // Nacharbeit (Sprites, Minimap …)
const { profile } = await cdp.send('Profiler.stop');

// self time aggregieren
const byId = new Map();
for (const n of profile.nodes) byId.set(n.id, n);
const self = new Map();
const total = profile.timeDeltas.reduce((a, b) => a + b, 0);
// Zeitachse aus timeDeltas aufbauen (Samples sind chronologisch)
const timeAt = [0];
for (const dt of profile.timeDeltas) timeAt.push((timeAt.at(-1) ?? 0) + dt);
for (let i = 0; i < profile.samples.length; i++) {
  const id = profile.samples[i];
  const dt = profile.timeDeltas[i] ?? 0;
  self.set(id, (self.get(id) ?? 0) + dt);
}

// Top-Funktionen pro 400-ms-Fenster
const nameOf = (id) => {
  const f = byId.get(id)?.callFrame ?? {};
  return f.functionName || '(anon)';
};
const urlOf = (id) =>
  (byId.get(id)?.callFrame?.url ?? '').replace(/^http:\/\/localhost:5001/, '');
const windows = new Map();
for (let i = 0; i < profile.samples.length; i++) {
  const t = Math.floor((timeAt[i] ?? 0) / 1000 / 400) * 400;
  const key = `${t}`;
  const m = windows.get(key) ?? new Map();
  const n = `${nameOf(profile.samples[i])} ${urlOf(profile.samples[i])}`;
  m.set(n, (m.get(n) ?? 0) + (profile.timeDeltas[i] ?? 0));
  windows.set(key, m);
}
for (const t of [...windows.keys()].sort((a, b) => a - b)) {
  const m = windows.get(t);
  const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  console.log(`\n-- Fenster ${t} ms`);
  for (const [n, us] of top)
    if (us / 1000 > 10)
      console.log(`   ${(us / 1000).toFixed(0).padStart(4)} ms  ${n}`);
}
const rows = [...self.entries()]
  .map(([id, us]) => {
    const n = byId.get(id);
    const f = n?.callFrame ?? {};
    const name = f.functionName || '(anonymous)';
    const url = (f.url || '').replace(/^http:\/\/localhost:5001/, '');
    return { name, url, ms: us / 1000 };
  })
  .sort((a, b) => b.ms - a.ms)
  .slice(0, 25);
console.log(`Profildauer ${total / 1000} ms`);
for (const r of rows)
  if (r.ms > 5)
    console.log(`${r.ms.toFixed(0).padStart(5)} ms  ${r.name}  ${r.url}`);
await browser.close();
