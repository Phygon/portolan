/**
 * The sidebar overview map — portolan's counterpart to csmapfx' „Übersichtskarte"
 * dialog. Instead of a second full map canvas it blits the whole-plane overview
 * bake the main view already maintains (`MapView.overview()`), draws the visible
 * rectangle of the main canvas on top, and answers click/drag by centring the
 * main map there (`MapView.centerOn`, whose `onView` fires brings the rectangle
 * back in sync).
 */
import type { MapView } from './map-view.ts';

const MIN_H = 96; // px the canvas keeps even for a very wide map
const MAX_H = 240; // px it keeps even for a very tall one — the sidebar stays readable

const MUTED = '#93a1b0'; // --color-muted
const ACCENT = '#22d3ee'; // --color-accent

export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly view: MapView;
  private dragging = false;

  constructor(canvas: HTMLCanvasElement, view: MapView) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d context unavailable');
    this.ctx = ctx;
    this.view = view;

    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
      this.center(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.dragging) this.center(e);
    });
    const stop = (): void => {
      this.dragging = false;
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);

    // Sidebar collapse, fold toggles and window resize all change the canvas box.
    new ResizeObserver(() => this.refresh()).observe(canvas);
  }

  /** Centre the main map on the world point under the pointer. */
  private center(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const m = this.layout(rect.width, rect.height);
    if (!m) return;
    const wx = m.minWx + (e.clientX - rect.left - m.ox) / m.ms;
    const wy = m.minWy + (e.clientY - rect.top - m.oy) / m.ms;
    this.view.centerOn(wx, wy); // its onView fires and refreshes us
  }

  private layout(cssW: number, cssH: number) {
    const bake = this.view.overview();
    if (!bake || cssW <= 0 || cssH <= 0) return null;
    const bw = bake.maxWx - bake.minWx;
    const bh = bake.maxWy - bake.minWy;
    const ms = Math.min(cssW / bw, cssH / bh);
    return {
      bake,
      minWx: bake.minWx,
      minWy: bake.minWy,
      ms,
      ox: (cssW - bw * ms) / 2,
      oy: (cssH - bh * ms) / 2,
    };
  }

  /** Redraw: bake blit + viewport rectangle. Cheap — one drawImage and one stroke. */
  refresh(): void {
    const bake = this.view.overview();
    // The canvas height follows the map's aspect so a wide map is not letterboxed
    // into a tall empty box. Setting the same value again changes nothing, so the
    // ResizeObserver this triggers cannot loop.
    if (bake && this.canvas.clientWidth > 0) {
      const bw = bake.maxWx - bake.minWx;
      const bh = bake.maxWy - bake.minWy;
      const h = Math.round(
        Math.min(MAX_H, Math.max(MIN_H, this.canvas.clientWidth * (bh / bw))),
      );
      this.canvas.style.height = `${h}px`;
    }

    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    if (cssW <= 0 || cssH <= 0) return; // sidebar collapsed or fold closed

    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(cssW * dpr);
    const ph = Math.round(cssH * dpr);
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Schwarz wie csmapfx' Minimap (FXRGB(0,0,0)): auch der Letterbox-Raum um den
    // Bake ist Schwarz, nicht das Panel.
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, cssW, cssH);

    const m = this.layout(cssW, cssH);
    if (!m) {
      ctx.fillStyle = MUTED;
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('keine Karte geladen', cssW / 2, cssH / 2);
      return;
    }

    ctx.drawImage(
      m.bake.canvas,
      m.ox,
      m.oy,
      (m.bake.maxWx - m.bake.minWx) * m.ms,
      (m.bake.maxWy - m.bake.minWy) * m.ms,
    );

    // The visible rectangle of the main canvas. It may hang past the map when the
    // view is zoomed out beyond the fit — the canvas clips it, as csmapfx' does.
    const v = this.view.viewportWorld();
    const rx = m.ox + (v.x - m.minWx) * m.ms;
    const ry = m.oy + (v.y - m.minWy) * m.ms;
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, v.w * m.ms, v.h * m.ms);
  }
}
