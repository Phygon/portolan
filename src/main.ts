import { MapView } from './render/map-view.ts';
import { TerrainSprites } from './render/sprites.ts';
import { TERRAIN_COLORS, TERRAIN_LABELS, type Region, type Terrain } from './model.ts';
import type { CrSummary } from './cr/parse.ts';
import { readView, writeView, type FlagStore } from './settings.ts';

type WorkerRequest = { buffer: ArrayBuffer; name: string };
type WorkerResponse =
  | { ok: true; name: string; ms: number; summary: CrSummary }
  | { ok: false; name: string; error: string };

const $ = <T extends Element>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as unknown as T;
};

const canvas = $<HTMLCanvasElement>('map');
const statusEl = $<HTMLSpanElement>('status');
const fileInput = $<HTMLInputElement>('file');
const planeSelect = $<HTMLSelectElement>('plane');
const fitButton = $<HTMLButtonElement>('fit');
const islandsToggle = $<HTMLInputElement>('islands');
const highlightToggle = $<HTMLInputElement>('highlight');
const tilesToggle = $<HTMLInputElement>('tiles');
const legend = $<HTMLUListElement>('legend');
const detail = $<HTMLDListElement>('detail');
const drop = $<HTMLDivElement>('drop');
const loading = $<HTMLDivElement>('loading');
const loadingText = $<HTMLSpanElement>('loadingtext');
const wrap = $<HTMLDivElement>('canvaswrap');

let summary: CrSummary | null = null;
let worker: Worker | null = null;
let sprites: TerrainSprites | null = null;
let spritesFailed = false;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker/parse-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (!message.ok) {
        loading.hidden = true;
        if (!summary) drop.hidden = false; // empty viewer: hint again
        statusEl.textContent = `parse failed: ${message.error}`;
        return;
      }
      show(message.summary, message.name, message.ms);
    });
  }
  return worker;
}

const view = new MapView(canvas);

/**
 * The header toggles are the map's look, so they survive a reload. Storage can be
 * missing (private mode) or throw; `settings.ts` falls back to the defaults then.
 */
const store: FlagStore | undefined = typeof localStorage === 'undefined' ? undefined : localStorage;
const savedView = readView(store);
tilesToggle.checked = savedView.tiles;
islandsToggle.checked = savedView.islands;
highlightToggle.checked = savedView.highlight;
view.showSprites = savedView.tiles;
view.showIslands = savedView.islands;
view.showHighlight = savedView.highlight;

const persistView = (): void =>
  writeView(
    { tiles: tilesToggle.checked, islands: islandsToggle.checked, highlight: highlightToggle.checked },
    store,
  );

view.onHover = (region, cell) => {
  if (!loading.hidden) return; // the loading line owns the status bar meanwhile
  if (region) {
    const island = view.islandAt(region);
    const where = island?.name
      ? ` auf ${island.name}`
      : island
        ? ` · unbenannte Insel (${island.cells.length} Hex)`
        : '';
    statusEl.textContent = `${region.name ?? '(unnamed)'} (${region.x},${region.y})${where}`;
  }
  else if (summary) statusEl.textContent = `${summary.regions.length} regions · cursor (${cell.x},${cell.y})`;
  else statusEl.textContent = 'no report loaded';
};
view.onSelect = renderDetail;

function stage(text: string): void {
  loading.hidden = false;
  drop.hidden = true; // an empty viewer would otherwise show the hint through the spinner
  loadingText.textContent = text;
  statusEl.textContent = text;
}

/**
 * Building the hex paths and flooding the islands blocks the main thread, so the
 * work runs one painted frame after the indicator appears — started in the same
 * task it would never be visible.
 */
function afterPaint(text: string, work: () => void): void {
  stage(text);
  requestAnimationFrame(() => requestAnimationFrame(work));
}

function renderLegend(s: CrSummary): void {
  const counts = new Map<Terrain, number>();
  for (const r of s.regions) counts.set(r.terrain, (counts.get(r.terrain) ?? 0) + 1);

  legend.innerHTML = '';
  for (const [terrain, count] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    const li = document.createElement('li');
    const swatch = document.createElement('i');
    swatch.style.background = TERRAIN_COLORS[terrain];
    const tile = sprites && tilesToggle.checked ? sprites.urlFor(terrain) : undefined;
    if (tile) {
      swatch.style.backgroundImage = `url("${tile}")`;
      swatch.style.backgroundSize = 'contain';
      swatch.style.backgroundRepeat = 'no-repeat';
    }
    li.append(swatch, document.createTextNode(`${TERRAIN_LABELS[terrain]} — ${count}`));

    if (terrain === 'unknown') {
      const raws = [...new Set(s.regions.map((r) => r.terrainRaw).filter((v): v is string => !!v))].slice(0, 4);
      if (raws.length) li.append(document.createTextNode(` (${raws.join(', ')})`));
    }
    legend.append(li);
  }
}

function renderPlanes(s: CrSummary): void {
  planeSelect.hidden = s.planes.length <= 1;
  planeSelect.innerHTML = '';
  for (const plane of s.planes) {
    const option = document.createElement('option');
    option.value = String(plane);
    option.textContent = plane === 0 ? 'plane 0 (surface)' : `plane ${plane}`;
    planeSelect.append(option);
  }
}

function renderDetail(region: Region | null): void {
  detail.innerHTML = '';
  const rows: [string, string][] = region
    ? [
        ['name', region.name ?? '—'],
        ['coords', `(${region.x}, ${region.y}) · plane ${region.plane}`],
        ['terrain', region.terrainRaw ?? TERRAIN_LABELS[region.terrain]],
        ['island', view.islandNameAt(region) ?? '—'],
        ['id', region.id ?? '—'],
      ]
    : [
        ['—', 'click a hex'],
      ];

  for (const [term, value] of rows) {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = term;
    dd.textContent = value;
    detail.append(dt, dd);
  }
}

function show(s: CrSummary, name: string, ms: number): void {
  summary = s;
  drop.hidden = true; // the hint is for an empty viewer only
  afterPaint(`zeichne ${s.regions.length} Regionen …`, () => {
    renderLegend(s);
    renderPlanes(s);
    view.setData(s.regions, s.planes[0] ?? 0);
    loading.hidden = true;
    let other = 0;
    for (const [type, count] of Object.entries(s.blockCounts)) if (type !== 'REGION') other += count;
    statusEl.textContent =
      `${name} · turn ${s.turn ?? '?'} · ${s.regions.length} regions · ${other} other blocks · ${s.charset} · ${Math.round(ms)} ms` +
      (spritesFailed ? ' · ohne Terrain-Bilder' : '');
  });
}

async function loadFile(file: File): Promise<void> {
  const size = `${(file.size / 1024 / 1024).toFixed(1)} MB`;
  stage(`lese ${file.name} (${size}) …`);
  const buffer = await file.arrayBuffer();
  stage(`parsen ${file.name} (${size}) …`);
  getWorker().postMessage({ buffer, name: file.name } satisfies WorkerRequest, [buffer]);
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void loadFile(file);
});

planeSelect.addEventListener('change', () => {
  const s = summary;
  if (!s) return;
  afterPaint(`Ebene ${planeSelect.value} …`, () => view.setData(s.regions, Number(planeSelect.value)));
});

fitButton.addEventListener('click', () => view.fit());

islandsToggle.addEventListener('change', () => {
  view.showIslands = islandsToggle.checked;
  view.draw();
  persistView();
});

highlightToggle.addEventListener('change', () => {
  view.showHighlight = highlightToggle.checked;
  view.draw();
  persistView();
});

tilesToggle.addEventListener('change', () => {
  view.showSprites = tilesToggle.checked;
  view.draw();
  if (summary) renderLegend(summary); // the legend shows the tile or the colour
  persistView();
});

/**
 * csmapfx region graphics. Small (~100 KB) and optional: without them the map
 * stays the flat-colour viewer, so a missing manifest must not block anything.
 */
void TerrainSprites.load()
  .then((loaded) => {
    sprites = loaded;
    view.sprites = loaded;
    if (summary) renderLegend(summary);
    view.draw();
  })
  .catch(() => {
    spritesFailed = true;
    view.draw();
  });

const resize = (): void => view.resize(wrap.clientWidth, wrap.clientHeight, window.devicePixelRatio || 1);
new ResizeObserver(resize).observe(wrap);
resize();

let dragDepth = 0;
const endDrag = (): void => {
  wrap.classList.remove('dragging');
  drop.hidden = Boolean(summary); // keep the hint only while nothing is loaded
};
window.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth++;
  wrap.classList.add('dragging');
  if (!summary) drop.hidden = false;
});
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) endDrag();
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  endDrag();
  const file = event.dataTransfer?.files?.[0];
  if (file) void loadFile(file);
});

getWorker();
