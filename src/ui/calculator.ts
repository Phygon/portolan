import type { CrSummary } from '../cr/parse.ts';
import type { Region, Terrain } from '../model.ts';
import { cellCenter } from '../render/hex.ts';
import type { MapView } from '../render/map-view.ts';
import { monsterText } from '../render/monsters.ts';
import {
  isCompleteHarbor,
  largestShip,
  shippingHover,
} from '../render/shipping.ts';
import { zoneColor } from '../render/zones.ts';
import type { HexPos } from '../route/astar.ts';
import type { RouteOutcome } from '../route/compute.ts';
import {
  EXPR_HELP,
  VARIABLES as EXPR_VARIABLES,
  type ExprVars,
  evaluateExpression,
  failedTokenRange,
  regionAttrMatches,
  regionHasAttr,
  type ScalarVar,
} from '../route/expr.ts';
import {
  directionOf,
  isRouteInput,
  parseRoute,
  pathToTokens,
  ROUTE_DIRS,
  type Route,
  unknownTokens,
} from '../route/route.ts';
import { canLand, departureViolation, landedCoast } from '../route/ship.ts';
import {
  buildSearchIndex,
  emptySearchIndex,
  type Place,
  type SearchHit,
  type SearchIndex,
  searchPlaces,
} from '../search/search.ts';
import {
  type AnswerEntry,
  appendAnswer,
  appendHistory,
  lastAnswer as newestAnswer,
  restoreAnswerStack,
} from './calculator-history.ts';
import { $ } from './dom.ts';

export type { AnswerEntry } from './calculator-history.ts';

export interface CalculatorState {
  readonly summary: CrSummary | null;
  readonly selected: Region | null;
  routeAnchor: HexPos | null;
  /** where the route starts, kept apart from the selection (DESIGN.md §20) */
  routeOrigin: RouteOrigin | null;
}

export interface CalculatorUIOptions {
  view: MapView;
  state: CalculatorState;
  promptBox: HTMLFormElement;
  scheduleSession: () => void;
  gotoPlace: (place: Place) => void;
  terrainSwatch: () => { root: HTMLElement; fill: HTMLElement };
  applyTerrainSwatch: (el: HTMLElement, terrain: Terrain) => void;
  /** how the route search may travel (the route tool's panel) */
  getWay: () => RouteWay;
  /** a route is being clicked together: the route tool takes over */
  onRouteStart: () => void;
  onUndoChange: (can: { undo: boolean; clear: boolean }) => void;
  /** the panel's overrides of what the CR says about the ship */
  getShipChoice: () => ShipChoice;
  onShipChange: (ship: ShipState | null) => void;
}

export interface ShipChoice {
  /** holds for the hex `at` (`x,y`) only; coast null = any */
  coast: { at: string; coast: number | null } | null;
  boat: boolean | null;
}

/** The ship as the next leg sees it. */
export interface ShipState {
  at: string;
  /** the region meant, for the panel: name and coordinates */
  place: string;
  /** null = it may leave in any direction */
  coast: number | null;
  /** the coasts of the ships the CR reports there, each with its biggest */
  offered: { coast: number; typ: string }[];
  boat: boolean;
}

export interface RouteOrigin extends HexPos {
  plane: number;
}

export interface RouteWay {
  base: 'auto' | 'land' | 'sea';
  /** sea legs prefer coastal water */
  coast: boolean;
}

export interface CalculatorUI {
  showStatus(text: string, warn: boolean): void;
  clearPreview(): void;
  applyRouteInput(): void;
  clearRoutePrompt(): void;
  clearRouteAnchor(): void;
  /** Take back the last clicked target, or the start of an empty line. */
  undoRoute(): void;
  /** Drop the route and its start; an equation in the box stays. */
  clearRoute(): void;
  /** Compute the last clicked leg again, after the way changed. */
  recomputeRoute(): void;
  postTerrain(): void;
  rebuildSearchIndex(): void;
  clearSearchIndex(): void;
  restorePrompt(
    route: string | undefined,
    ansStack: AnswerEntry[] | undefined,
    origin?: RouteOrigin,
  ): void;
  getPromptSession(): {
    route: string;
    ansStack: AnswerEntry[];
    origin?: RouteOrigin;
  };
  /** Listener, Timer, Worker und Renderer-Callbacks wieder abnehmen. */
  dispose(): void;
}

const WAY_NAMES = {
  land: 'Landweg',
  sea: 'Seeweg',
  coast: 'Küstenweg',
  mixed: 'Gemischter Weg',
} as const;

export function setupCalculatorUI({
  view,
  state,
  promptBox,
  scheduleSession,
  gotoPlace,
  terrainSwatch,
  applyTerrainSwatch,
  getWay,
  onRouteStart,
  onUndoChange,
  getShipChoice,
  onShipChange,
}: CalculatorUIOptions): CalculatorUI {
  const listeners = new AbortController();
  const { signal } = listeners;
  const statusEl = $<HTMLSpanElement>('status');
  const loading = $<HTMLDivElement>('loading');
  const routeInput = $<HTMLInputElement>('routeinput');
  const routeLab = $<HTMLOutputElement>('routelab');
  const promptMode = $<HTMLSpanElement>('promptmode');
  const ansLineEl = $<HTMLElement>('ansline');
  const routeHl = $<HTMLDivElement>('routehl');
  const promptSearchWrap = $<HTMLDivElement>('promptsearchwrap');
  const promptSearch = $<HTMLUListElement>('promptsearch');
  const promptHelpWrap = $<HTMLDivElement>('prompthelpwrap');
  const promptHelp = $<HTMLUListElement>('prompthelp');

  /** The start of the route: its own, else the selection on this plane,
   *  which becomes the start as soon as a route is built from it. */
  function startCell(): HexPos | null {
    const cell =
      state.routeOrigin?.plane === view.currentPlane
        ? state.routeOrigin
        : state.selected?.plane === view.currentPlane
          ? state.selected
          : null;
    return cell ? { x: cell.x, y: cell.y } : null;
  }

  function setOrigin(cell: HexPos): void {
    state.routeOrigin = { x: cell.x, y: cell.y, plane: view.currentPlane };
  }

  /** the next leg starts at the end of the line */
  function routeStart(): HexPos | null {
    return state.routeAnchor ?? startCell();
  }

  /**
   * Hover preview (Shift held): while a region is selected, every hovered
   * region shows its route from the selection as a dashed sketch — recomputed
   * only when the hovered cell changes. Alt held forces the sea route (like
   * Alt+Shift+Enter in the searches), Shift+click chains the sketch into the
   * calculator box. The preview runs on a reduced expansion budget: it is
   * interactive, the committed route keeps the full one.
   */
  const PREVIEW_MAX_EXPAND = 77777;

  /** Search rows show their route distance. The A* budget (ROW_EXPAND_BUDGET)
   *  bounds how far the search may explore per row; past it the row shows the
   *  lower bound „≥N Hex“ — the goal is at least N away, not an artificial cap. */
  const ROW_EXPAND_BUDGET = 77777;

  let shiftHeld = false;
  let altHeld = false;
  let lastHover: {
    region: Region | null;
    cell: { x: number; y: number };
  } | null = null;
  let previewCell: { x: number; y: number } | null = null;
  /**
   * The status line is base + preview suffix, recomposed on every update —
   * appending to `textContent` would stack a suffix per Alt press/release.
   */
  let hoverStatus = '';
  let previewSuffix = '';
  /** the status line turns route-red while the preview says "kein Weg" */
  let previewWarn = false;

  /**
   * Status lines that outlive the hover line: what a click or Shift+Enter was
   * about stays on the bar until the pointer moves to another cell — releasing
   * Shift must not replace it with the hover text of the cell the pointer
   * happens to rest on. A fresh live preview supersedes the pin explicitly.
   */
  let pinnedStatus: { text: string; warn: boolean; cell: string } | null = null;

  /**
   * Flashes the pill twice: whenever a commit is refused or fails to parse
   * (blocked Shift+click, Enter on a broken formula or on a route whose tokens
   * run out), the box points at itself as the reason.
   */
  function flashPromptBox(): void {
    promptBox.classList.remove('flash-error');
    void promptBox.offsetWidth; // restart the animation if it is still running
    promptBox.classList.add('flash-error');
  }
  // the class must not linger: a stale one would let any state-dependent rule
  // on #promptbox re-run the flash later (hover used to restart it)
  promptBox.addEventListener(
    'animationend',
    (e) => {
      if (e.animationName === 'promptbox-flash')
        promptBox.classList.remove('flash-error');
    },
    { signal },
  );

  function showStatus(text: string, warn: boolean): void {
    pinnedStatus = {
      text,
      warn,
      cell: lastHover ? `${lastHover.cell.x},${lastHover.cell.y}` : '',
    };
    statusEl.textContent = text;
    statusEl.classList.toggle('warn', warn);
  }

  function applyHoverStatus(): void {
    if (pinnedStatus) {
      const cell = lastHover ? `${lastHover.cell.x},${lastHover.cell.y}` : '';
      if (cell === pinnedStatus.cell) {
        statusEl.textContent = pinnedStatus.text;
        statusEl.classList.toggle('warn', pinnedStatus.warn);
        return;
      }
      pinnedStatus = null; // the pointer moved on: the hover line is what matters now
    }
    if (!hoverStatus) return; // before the first hover the line belongs to others
    statusEl.textContent = hoverStatus + previewSuffix;
    statusEl.classList.toggle('warn', previewWarn);
  }

  let hoverToken = 0;

  function clearPreview(): void {
    ++hoverToken; // a search still under way must not bring the sketch back
    previewSuffix = '';
    previewHexes = null;
    renderRouteLab();
    if (!previewCell) return;
    previewCell = null;
    view.setPreview(null);
    view.setBlockedCursor(false);
    previewWarn = false;
    applyHoverStatus();
  }

  async function updateHoverPreview(force = false): Promise<void> {
    const hover = lastHover;
    // while the `/` popover is open the search owns the preview; and a
    // selection on another plane never anchors a route: after a plane switch
    // it would read as coordinates on *this* plane's grid
    if (
      !promptSearchWrap.hidden ||
      !(
        view.overlayTool === 'route' ||
        (shiftHeld && view.overlayTool === 'none')
      ) ||
      !startCell() ||
      !hover?.region
    ) {
      ++hoverToken; // invalidate an in-flight preview so it cannot overwrite this clear
      clearPreview();
      previewSuffix = '';
      // while the popover is open the search owns the preview — its delta stays;
      // otherwise the hover preview is gone and so is the chip's delta
      if (promptSearchWrap.hidden) {
        previewHexes = null;
        renderRouteLab();
      }
      applyHoverStatus();
      return;
    }
    const r = hover.region;
    const { x, y } = hover.cell;
    if (!force && previewCell && previewCell.x === x && previewCell.y === y)
      return; // same cell — nothing new to draw or say
    previewCell = { x, y };
    // the preview leaves from the chain's current start: the last pin, or the
    // selection — so Shift+clicks keep chaining what you see
    const start = routeStart()!;
    if (r.x === start.x && r.y === start.y) {
      ++hoverToken; // invalidate an in-flight preview so it cannot overwrite this clear
      view.setPreview(null); // the route to yourself is a dot
      view.setBlockedCursor(false);
      previewSuffix = '';
      previewWarn = false;
      previewHexes = null;
      renderRouteLab();
      applyHoverStatus();
      return;
    }
    const token = ++hoverToken;
    const res = await computeRouteAsync(
      start,
      { x: r.x, y: r.y },
      altHeld,
      PREVIEW_MAX_EXPAND,
    );
    // latest wins: a newer pointermove (or a key release) posted after this one,
    // so this result is stale — drop it, the newer preview owns the map
    if (token !== hoverToken) return;
    if (res.ok) {
      pinnedStatus = null; // a fresh sketch supersedes the pinned message
      view.setPreview(res.path, res.mode);
      view.setBlockedCursor(false);
      const kind = WAY_NAMES[res.mode];
      previewSuffix = ` · ${kind} ${res.path.length - 1} Hex`;
      previewWarn = false;
      previewHexes = res.path.length - 1; // the chip's „+N Regionen“ delta
      renderRouteLab();
    } else {
      // no way through: the best partial walk shows how far either mode got,
      // ending in a red ✕ — and the cursor says "no" before anyone clicks
      previewWarn = true;
      view.setBlockedCursor(true);
      if (res.partial) {
        pinnedStatus = null; // a fresh sketch supersedes the pinned message
        view.setPreview(res.partial.cells, res.partial.mode, res.partial.end);
        previewSuffix = ` · kein Weg — Teilpfad ${res.partial.cells.length - 1} Hex`;
      } else {
        view.setPreview(null);
        previewSuffix = ' · kein Weg';
      }
      // no way through: the chip must not claim a „+N“ for an unreachable goal
      previewHexes = null;
      renderRouteLab();
    }
    applyHoverStatus();
  }

  view.onHover = (region, cell) => {
    if (!loading.hidden) return; // the loading line owns the status bar meanwhile
    // null cell = the pointer left the canvas — drop the hover, no fake (0,0)
    lastHover = cell ? { region, cell } : null;
    // overlay tool: the status line names the zone or pin under the cursor
    if (view.overlayTool === 'zone' && cell) {
      const zone = view.zoneAtCell(cell.x, cell.y);
      if (zone) {
        const color = zoneColor(zone.color);
        const shape =
          zone.shape.kind === 'disk'
            ? `Radius ${zone.shape.radius}`
            : `${zone.shape.cells.length} Hex`;
        hoverStatus =
          zone.label === ''
            ? `Zone · ${color.label} · ${shape}`
            : `Zone · ${color.label} · ${shape} · ${zone.label}`;
        applyHoverStatus();
        return;
      }
    }
    if (view.overlayTool === 'pin' && cell) {
      const pin = view.pinAtCell(cell.x, cell.y);
      if (pin) {
        const color = zoneColor(pin.color);
        hoverStatus =
          pin.label === ''
            ? `Pin · ${color.label}`
            : `Pin · ${color.label} · ${pin.label}`;
        applyHoverStatus();
        return;
      }
    }
    if (region) {
      const island = view.islandAt(region);
      const where = island?.name
        ? ` auf ${island.name}`
        : island
          ? ` · unbenannte Insel (${island.cells.length} Hex)`
          : '';
      const signs = [shippingHover(region), monsterText(region)]
        .filter(Boolean)
        .join(' · ');
      hoverStatus = `${region.name ?? '(unbenannt)'} (${region.x},${region.y})${where}${signs ? ` · ${signs}` : ''}`;
    } else if (state.summary)
      hoverStatus = cell
        ? `${state.summary.regions.length} Regionen · Kein Hex (${cell.x},${cell.y})`
        : `${state.summary.regions.length} Regionen`;
    else hoverStatus = 'keine Karte geladen';
    if (shiftHeld || view.overlayTool === 'route') updateHoverPreview();
    // without Shift the suffix is stale anyway — recompose cleanly
    else applyHoverStatus();
  };
  // Shift+click chains the route into the calculator box — no overlay path:
  // the route shows as `ROUTE O NO …` tokens (arrows drawn from the selection)
  // and in the hover preview. The selection stays; the chain continues from the
  // last token's hex.
  /** Commits run one after the other: each starts where the last one ended. */
  let commits: Promise<unknown> = Promise.resolve();

  function enqueue(job: () => Promise<unknown>): void {
    commits = commits.then(job).catch((error) => console.error(error));
  }

  /** what a search was started for: an answer for anything else is dropped */
  function lineKey(): string {
    const start = startCell();
    return `${view.currentPlane}|${start?.x},${start?.y}|${routeInput.value}`;
  }

  /** A full search on the worker; null when the line moved on meanwhile. */
  async function searchRoute(
    from: HexPos,
    goal: HexPos,
    forceSea: boolean,
  ): Promise<RouteOutcome | null> {
    const key = lineKey();
    const slow = window.setTimeout(
      () => showStatus('Route wird gesucht …', false),
      300,
    );
    const outcome = await computeRouteAsync(from, goal, forceSea);
    window.clearTimeout(slow);
    return key === lineKey() ? outcome : null;
  }

  async function commitTarget(
    to: Region,
  ): Promise<'added' | 'refused' | 'stale'> {
    view.clearGhost(); // a pinned failure marker belongs to the previous attempt
    const blocked = blockedBoxMessage(false);
    if (blocked) {
      // a box that is not a route line cannot accept the tokens: the click
      // then does nothing at all — no box write, no marker, no success claim
      flashPromptBox();
      showStatus(blocked, true);
      return 'refused';
    }
    onRouteStart();
    clearPreview(); // the sketch became part of the line
    const targetName = to.name ?? '(unbenannt)';
    const start = routeStart();
    if (!start) return 'refused';
    const from = regionOn(start.x, start.y);
    // Shift+click on the line's current end — its target — marks a pause there
    // instead of routing: csmapfx's pause token (`P`, any prefix of PAUSE)
    // appended once; a second click changes nothing. With no route line in the
    // box there is no line end to pause on
    if (start.x === to.x && start.y === to.y) {
      let added = false;
      const text = routeInput.value.trim();
      const tokens = text.split(/\s+/);
      const last = (tokens[tokens.length - 1] ?? '').toUpperCase();
      if (!isRouteInput(text)) {
        showStatus(
          `Keine Route-Zeile — ${targetName} hat noch kein Ziel`,
          false,
        );
      } else if ('PAUSE'.startsWith(last)) {
        showStatus(`Pause bei ${targetName} steht schon`, true);
      } else {
        const before = routeInput.value;
        routeInput.value = `${text} P`;
        remember(before, null);
        added = true;
        showStatus(`Pause bei ${targetName}`, false);
        applyRouteInput();
      }
      return added ? 'added' : 'refused';
    }
    const forceSea = altHeld;
    const res = await searchRoute(start, { x: to.x, y: to.y }, forceSea);
    if (!res) return 'stale';
    if (!res.ok) {
      // the attempt stays visible on the map: the partial path pinned, ending
      // in the red ✕ where the walk stopped
      if (res.partial)
        view.setGhost(res.partial.cells, res.partial.mode, res.partial.end);
      const part = res.partial
        ? ` — Teilpfad ${res.partial.cells.length - 1} Hex markiert`
        : '';
      const way = forceSea ? 'sea' : getWay().base;
      const missing = {
        auto: 'Kein Land- oder Seeweg',
        land: 'Kein Landweg',
        sea: 'Kein Seeweg',
      }[way];
      const ashore =
        way !== 'land' &&
        to.terrain !== 'ocean' &&
        !canLand(to.terrain, hasHarbor(to.x, to.y), shipAt(start, null).boat)
          ? ' (dort kann kein Schiff anlegen)'
          : '';
      showStatus(`${missing} nach ${targetName}${ashore}${part}`, true);
      return 'refused';
    }
    state.routeAnchor = res.path[res.path.length - 1]!;
    const kind = WAY_NAMES[res.mode];
    showStatus(
      `${kind}: ${res.path.length - 1} Hex · ${from?.name ?? '(unbenannt)'} → ${targetName}`,
      false,
    );
    const before = routeInput.value;
    writeCommittedRouteToBox(res.path);
    remember(before, { x: to.x, y: to.y });
    return 'added';
  }
  view.onShiftCommit = (to) => {
    // without a start and a selection the click only selects
    const start = startCell();
    if (!start) return false;
    if (state.routeOrigin?.plane !== view.currentPlane) setOrigin(start);
    enqueue(() => commitTarget(to));
    return true;
  };
  view.onRouteClick = (region) => {
    // the first click picks the start, every further one the next target
    if (state.routeOrigin?.plane === view.currentPlane) {
      enqueue(() => commitTarget(region));
      return;
    }
    segments.length = 0;
    setOrigin(region);
    applyRouteInput();
  };

  /** One clicked target: the line before and after it. A line edited by hand
   *  no longer matches `after`, and nothing rewrites it. */
  interface Segment {
    before: string;
    after: string;
    /** null: a pause */
    to: HexPos | null;
  }
  const segments: Segment[] = [];

  function remember(before: string, to: HexPos | null): void {
    segments.push({ before, after: routeInput.value, to });
    publishUndo();
  }

  function lastSegment(): Segment | undefined {
    const last = segments.at(-1);
    return last && last.after.trim() === routeInput.value.trim()
      ? last
      : undefined;
  }

  function publishUndo(): void {
    const text = routeInput.value.trim();
    const startOnly = !text && state.routeOrigin !== null;
    onUndoChange({
      undo: lastSegment() !== undefined || startOnly,
      clear: isRouteInput(text) || startOnly,
    });
  }

  function setLine(text: string): void {
    lineHadRoute = false; // a line emptied by undo or recompute keeps its start
    routeInput.value = text;
    view.clearGhost();
    clearPreview();
    applyRouteInput(); // arrows, chip and anchor follow at once
  }

  function undoRoute(): void {
    const last = lastSegment();
    if (last) {
      segments.pop();
      setLine(last.before);
    } else if (!routeInput.value.trim()) {
      state.routeOrigin = null; // nothing left but the start
      applyRouteInput();
    }
  }

  function clearRoute(): void {
    const text = routeInput.value.trim();
    if (text && !isRouteInput(text)) return;
    segments.length = 0;
    state.routeOrigin = null;
    setLine('');
  }

  function recomputeRoute(): void {
    enqueue(recomputeLastLeg);
  }

  async function recomputeLastLeg(): Promise<void> {
    const pause = lastSegment()?.to === null ? segments.at(-1) : undefined;
    const leg = pause ? segments.at(-2) : lastSegment();
    const to = leg?.to;
    const target = state.summary?.regions.find(
      (r) => r.plane === view.currentPlane && r.x === to?.x && r.y === to?.y,
    );
    if (!leg || !target) return;
    const kept = routeInput.value;
    const dropped = segments.splice(segments.indexOf(leg));
    setLine(leg.before);
    const result = await commitTarget(target);
    if (result === 'stale') return;
    if (result === 'refused') {
      segments.push(...dropped);
      routeInput.value = kept;
      applyRouteInput();
      return;
    }
    if (pause) {
      const before = routeInput.value;
      routeInput.value = `${before.trim()} P`;
      remember(before, null);
      applyRouteInput();
    }
  }

  // Shift/Alt are tracked globally: the preview reacts to the key, not to the
  // map. Leaving the window (Alt+Tab, app switch) drops both — a keyup we never
  // see must not leave the preview stuck on.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Shift' && !shiftHeld) {
        shiftHeld = true;
        updateHoverPreview(true);
      } else if (event.key === 'Alt' && !altHeld) {
        altHeld = true;
        if (shiftHeld) updateHoverPreview(true);
        if (!promptSearchWrap.hidden) updateSearchPreview();
      }
    },
    { signal },
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.key === 'Shift') {
        shiftHeld = false;
        updateHoverPreview(); // clears the sketch and the status suffix
      } else if (event.key === 'Alt') {
        altHeld = false;
        if (shiftHeld) updateHoverPreview(true);
        if (!promptSearchWrap.hidden) updateSearchPreview();
      }
    },
    { signal },
  );
  window.addEventListener(
    'blur',
    () => {
      shiftHeld = false;
      altHeld = false;
      updateHoverPreview();
    },
    { signal },
  );

  /**
   * The Taschenrechner box: routes start at the selected region, equations need
   * no selection. Like the session save, the map is only repainted once the
   * typing pauses (150 ms), not on every keystroke; Enter flushes at once.
   */
  /** The answer stack above the pill: committed `{line, value}` pairs, oldest
   *  first, capped at ANSWER_STACK_MAX — the newest is `ans`, and the stack shows
   *  the last few. Only Enter writes it, so an uncommitted edit never
   *  re-references a value it just changed. */
  let answerStack: AnswerEntry[] = [];

  function pushAnswer(line: string, value: number): void {
    appendAnswer(answerStack, line, value);
  }

  function lastAnswer(): AnswerEntry | undefined {
    return newestAnswer(answerStack);
  }

  /** The shell-style line history: every committed formula or route line (raw
   *  text, oldest first), capped and deduplicated. ↑/↓ walk it in the
   *  calculator and route modes — a `/` query keeps its keys for the popover. */
  const history: string[] = [];
  /** -1 = not browsing; otherwise the index into `history` on screen. */
  let histCursor = -1;
  /** what the box held when browsing started, restored past the newest line */
  let historyDraft = '';

  function pushHistory(line: string): void {
    appendHistory(history, line);
  }

  function showHistoryLine(): void {
    routeInput.value = history[histCursor] ?? '';
    routeInput.setSelectionRange(
      routeInput.value.length,
      routeInput.value.length,
    );
    // a programmatic value change fires no input event: chip, pill and arrows
    // must follow the browsed line at once, or the previous error's mark lingers
    applyRouteInput();
  }

  // the answer stack: a click on any line puts that committed line back
  ansLineEl.addEventListener(
    'click',
    (event) => {
      const btn = (event.target as HTMLElement).closest(
        'button[data-ans-index]',
      );
      if (!(btn instanceof HTMLElement)) return;
      const entry = answerStack[Number(btn.dataset['ansIndex'])];
      if (!entry) return;
      routeInput.value = entry.line;
      routeInput.focus();
      histCursor = -1; // editing what the stack put back ends any browsing
      applyRouteInput();
    },
    { signal },
  );

  /** ↑/↓/Esc while the box is not a search line: the browsing is stateless
   *  around the box itself — typing ends it, Esc restores the draft. */
  function historyKeys(event: KeyboardEvent): void {
    if (event.key === 'ArrowUp') {
      if (!history.length) return;
      event.preventDefault();
      if (histCursor === -1) {
        historyDraft = routeInput.value;
        histCursor = history.length - 1;
      } else if (histCursor > 0) histCursor--;
      showHistoryLine();
    } else if (event.key === 'ArrowDown') {
      if (histCursor === -1) return;
      event.preventDefault();
      if (histCursor < history.length - 1) {
        histCursor++;
        showHistoryLine();
      } else {
        histCursor = -1;
        routeInput.value = historyDraft; // past the newest: the draft returns
        applyRouteInput();
      }
    } else if (event.key === 'Escape' && histCursor !== -1) {
      event.preventDefault();
      histCursor = -1;
      routeInput.value = historyDraft;
      applyRouteInput();
    }
  }

  /** The answer stack above the pill: the last few committed lines and their
   *  values, newest closest to the pill; a click puts a line back. */
  function updateAnsLine(): void {
    ansLineEl.textContent = '';
    if (answerStack.length === 0) {
      ansLineEl.hidden = true;
      return;
    }
    for (const [i, entry] of answerStack.entries()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset['ansIndex'] = String(i);
      btn.textContent = `${entry.line} = ${formatValue(entry.value)}`;
      ansLineEl.append(btn);
    }
    ansLineEl.hidden = false;
  }

  /** The formula's variables: `ans` always; the coordinates and plane only
   *  with a selection — using x/y/plane without one then says so. `region`
   *  carries the selected region's CR tags for `REGION.<Attribut>`; an empty
   *  record is a selection whose region carries none, `undefined` no selection. */
  function exprVars(): ExprVars {
    const vars: ExprVars = { ans: lastAnswer()?.value };
    if (state.selected) {
      vars.x = state.selected.x;
      vars.y = state.selected.y;
      vars.plane = state.selected.plane;
      vars.region = state.selected.tags ?? {};
    }
    vars.regionAt = regionAtTags();
    return vars;
  }

  /** `REGION[x,y]` resolves on the plane on screen — a selection never anchors
   *  across planes, so neither do coordinates; `REGION[x,y,z]` names its plane
   *  exactly, as in Vorlage. All planes live in one map, so a plane switch
   *  needs no rebuild. A region without tags stays in the map as an empty
   *  record, so „nicht gefunden“ means the coordinates hold no region, not
   *  that it has no tags. */
  let regionAtCache: {
    src: CrSummary;
    byPos: Map<string, Record<string, number>>;
  } | null = null;

  function regionAtTags():
    | ((
        x: number,
        y: number,
        plane?: number | undefined,
      ) => Record<string, number> | undefined)
    | undefined {
    if (!state.summary) return undefined;
    if (regionAtCache === null || regionAtCache.src !== state.summary) {
      const byPos = new Map<string, Record<string, number>>();
      for (const region of state.summary.regions) {
        byPos.set(`${region.x},${region.y},${region.plane}`, region.tags ?? {});
      }
      regionAtCache = { src: state.summary, byPos };
    }
    const byPos = regionAtCache.byPos;
    return (x, y, plane) =>
      byPos.get(`${x},${y},${plane ?? view.currentPlane}`);
  }

  /** Chip and committed answer: trim float noise, no exponent games. */
  function formatValue(value: number): string {
    return String(Math.round(value * 1e10) / 1e10);
  }

  let routeTimer: number | undefined;

  function scheduleRouteInput(): void {
    window.clearTimeout(routeTimer);
    routeTimer = window.setTimeout(applyRouteInput, 150);
  }

  let lineHadRoute = false;

  function applyRouteInput(): void {
    drawRouteInput();
    view.setRouteStart(
      state.routeOrigin?.plane === view.currentPlane ? state.routeOrigin : null,
    );
    publishUndo();
    publishShip();
  }

  function regionOn(x: number, y: number): Region | undefined {
    const plane = view.currentPlane;
    return state.summary?.regions.find(
      (r) => r.plane === plane && r.x === x && r.y === y,
    );
  }

  function hasHarbor(x: number, y: number): boolean {
    const harbor = regionOn(x, y)?.harbor;
    return harbor !== undefined && isCompleteHarbor(harbor.size);
  }

  const terrainAt = (x: number, y: number) => view.terrainAt(x, y);

  /** The ship leaving `from`: the panel's choice, else the coast `route`
   *  landed at there, else what the CR reports for the ships in that hex. */
  function shipAt(from: HexPos, route: Route | null): ShipState {
    const at = `${from.x},${from.y}`;
    const choice = getShipChoice();
    const ships = regionOn(from.x, from.y)?.ships ?? [];
    const coasts = [
      ...new Set(
        ships.flatMap((s) => (s.kueste === undefined ? [] : s.kueste)),
      ),
    ];
    const offered = coasts.map((coast) => ({
      coast,
      typ: largestShip(ships.filter((s) => s.kueste === coast))?.typ ?? '',
    }));
    const atEnd = route && route.end.x === from.x && route.end.y === from.y;
    const landed = atEnd
      ? landedCoast(route, route.steps.length - 1, terrainAt)
      : null;
    const atStart =
      !route?.steps.length ||
      (route.start.x === from.x && route.start.y === from.y);
    const auto = hasHarbor(from.x, from.y)
      ? null
      : (landed ??
        (atStart && coasts.length === 1 ? (coasts[0] ?? null) : null));
    const start = route?.start ?? from;
    const fleet = regionOn(start.x, start.y)?.ships ?? [];
    return {
      at,
      place: `${regionOn(from.x, from.y)?.name ?? 'Region'} (${from.x}, ${from.y})`,
      coast: choice.coast?.at === at ? choice.coast.coast : auto,
      offered,
      boat:
        choice.boat ??
        (fleet.length > 0 && fleet.every((s) => s.typ === 'Boot')),
    };
  }

  function currentRoute(): Route | null {
    const start = startCell();
    return start ? parseRoute(routeInput.value, start) : null;
  }

  function publishShip(): void {
    const from = routeStart();
    const land = from && terrainAt(from.x, from.y);
    onShipChange(
      from && land !== undefined && land !== 'ocean'
        ? shipAt(from, currentRoute())
        : null,
    );
  }

  function drawRouteInput(): void {
    window.clearTimeout(routeTimer);
    scheduleSession(); // the typed text is part of the session: it survives a reload with this map
    const text = routeInput.value;
    // the popovers belong to the focused box: a map click re-anchors the
    // selection and reparses the line, but with the box unfocused (its blur
    // timer already closed the list) the reparse must not pop it back open
    const boxFocused = document.activeElement === routeInput;
    if (text.startsWith('/')) {
      // search mode: the line queries names instead of route or equation, so
      // the chip and the highlight layer stand down while the popover runs
      closePromptHelp();
      view.setRoute(null);
      setRouteLab('');
      renderRouteHighlight('', []);
      setPromptMode('search');
      if (!searchPaused && boxFocused) renderPromptSearch();
      return;
    }
    // `$` queries the function/variable cheat sheet — anywhere in the line,
    // since `$` is no formula character; route lines keep a `$` as the unknown
    // token it is (the walk stays drawn there, like a mid-line `/name`)
    const help = isRouteInput(text) ? null : helpToken(text);
    if (help) {
      view.setRoute(null);
      setRouteLab('');
      renderRouteHighlight('', []);
      setPromptMode('expr');
      if (boxFocused) renderPromptHelp();
      return;
    }
    closePromptHelp(); // the line moved off `$`: the cheat sheet goes with it
    // `REGION.` opens the attribute list here too — picking the row from the
    // `$` sheet lands `REGION.` through this reparse, with no input event to
    // open the list, so the reparse has to. The guards are the input
    // listener's: a selection to read, a word that is not yet an attribute,
    // at least one match, the line not dismissed, and the box focused (a map
    // click re-anchors and reparses — the list must not pop over the map)
    if (boxFocused && text !== promptHelpDismissed && regionHelpOpen(text)) {
      view.setRoute(null);
      setRouteLab('');
      renderRouteHighlight('', []);
      setPromptMode('expr');
      renderPromptHelp();
      return;
    }
    // a `/name` token mid-line opens the same popover list — Enter appends
    // the picked hit's leg to the line (like a Shift+click does)
    const nameTok = routeNameToken(text);
    if (!nameTok) closePromptSearch();
    if (!state.summary || !text.trim()) {
      view.setRoute(null);
      setRouteLab('');
      renderRouteHighlight('', []);
      view.clearGhost(); // an empty line ends the chain — and the marker with it
      state.routeAnchor = null; // an empty line ends the chain — the next route
      // an erased route takes its start along; a freshly clicked one stays
      if (lineHadRoute && !text.trim()) state.routeOrigin = null;
      lineHadRoute = false;
      // starts at the selection again
      setPromptMode('none');
      return;
    }

    const start = startCell();
    const route = parseRoute(text, start ?? { x: 0, y: 0 });
    if (route) {
      lineHadRoute = true;
      setPromptMode('route');
      // every typo in the line gets a pill, not just the one that ended the route
      renderRouteHighlight(text, unknownTokens(text));
      view.clearGhost(); // a route line supersedes the pinned failure marker
      // routes need a start region — on this plane, not a stale one from a
      // plane switch (its coordinates would land elsewhere on this grid)
      if (!start) {
        view.setRoute(null);
        setRouteLab('Hex wählen');
        return;
      }
      if (route.steps.length && state.routeOrigin?.plane !== view.currentPlane)
        setOrigin(start);
      view.setRoute(route);
      // the line is the chain: the next Shift+click continues where it ends —
      // after a reload that is the ROUTE text's goal, not the selection
      state.routeAnchor = route.end;
      // an unknown token ends the route (csmapfx) — portolan says so, in red
      // a `/`-token is the name search, not an error: no pill, no red chip —
      // the popover explains it while the line waits for the pick
      const bad =
        route.stoppedAt && !route.stoppedAt.token.startsWith('/')
          ? route.stoppedAt
          : undefined;
      routeChip = {
        kind: 'route',
        steps: route.steps.length,
        unknown: bad?.token,
        blocked:
          departureViolation(
            route,
            terrainAt,
            hasHarbor,
            shipAt(route.start, null).coast,
          ) ?? undefined,
      };
      renderRouteLab();
      // the name token being typed gets the popover list like a leading `/`
      if (nameTok && !searchPaused && boxFocused) renderPromptSearch();
      return;
    }

    view.setRoute(null);
    setPromptMode('expr');
    const expr = evaluateExpression(text, exprVars());
    // the calculator pills the word it choked on just like route typos do;
    // semantic errors (division by zero) have no token to mark
    const bad = failedTokenRange(text, expr);
    renderHighlight(text, bad ? [bad] : []);
    if (expr.ok) {
      setRouteLab(formatValue(expr.value));
    } else {
      setRouteLab(expr.error); // neither route nor equation: say why, quietly
    }
  }

  /** What the chip itself carries, without the preview delta: a route's step
   *  count plus an optional unknown-token suffix, plain text (equation value,
   *  error, „Hex wählen“), or nothing (empty/search line). */
  type RouteChip =
    | {
        kind: 'route';
        steps: number;
        unknown?: string | undefined;
        /** a direction no ship could leave that coast in */
        blocked?: string | undefined;
      }
    | { kind: 'text'; text: string }
    | { kind: 'none' };

  let routeChip: RouteChip = { kind: 'none' };

  /** Hex distance of the active preview — hover sketch or popover hit. Null:
   *  none. The chip appends it as „+N Regionen“ in the accent colour, so the
   *  distance to the preview's goal sits right where the line is typed. */
  let previewHexes: number | null = null;

  function setRouteLab(text: string): void {
    routeChip = text ? { kind: 'text', text } : { kind: 'none' };
    renderRouteLab();
  }

  /** The chip: its own content, plus the preview delta „+N“ while a preview is
   *  active. A route line reads „3 +2 Regionen“ (the delta in the accent
   *  colour); a „ROUTE“ without steps or a search line shows the delta alone;
   *  an equation keeps its value — the delta belongs to the route/search world.
   *  An unknown route token still tints the whole chip route-red. */
  function renderRouteLab(): void {
    routeLab.textContent = '';
    routeLab.classList.remove('warn');
    const n = previewHexes;
    const showDelta = n !== null && n > 0;
    if (routeChip.kind === 'route') {
      if (routeChip.steps > 0) {
        routeLab.append(`${routeChip.steps} `);
        // the noun agrees with the number right before it: the delta when one
        // is shown („3 +2 Regionen“), the step count otherwise („3 Regionen“)
        if (showDelta && n !== null)
          routeLab.append(deltaSpan(n), ` ${n === 1 ? 'Region' : 'Regionen'}`);
        else routeLab.append(routeChip.steps === 1 ? 'Region' : 'Regionen');
      } else if (showDelta && n !== null) {
        routeLab.append(deltaSpan(n), ` ${n === 1 ? 'Region' : 'Regionen'}`);
      } else {
        routeLab.textContent = 'keine Schritte';
      }
      if (routeChip.unknown) {
        routeLab.append(` · „${routeChip.unknown}" unbekannt`);
        routeLab.classList.add('warn');
      }
      if (routeChip.blocked) {
        routeLab.append(` · Ablegen nach ${routeChip.blocked} nicht möglich`);
        routeLab.classList.add('warn');
      }
      return;
    }
    if (routeChip.kind === 'text') {
      routeLab.textContent = routeChip.text;
      return;
    }
    if (showDelta && n !== null)
      routeLab.append(deltaSpan(n), ` ${n === 1 ? 'Region' : 'Regionen'}`);
  }

  function deltaSpan(n: number): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = 'text-accent';
    el.textContent = `+${n}`;
    return el;
  }

  /** The leading mode glyph: a map pin while the line walks a route, a
   *  magnifier while it queries names, a calculator while it computes. Hidden
   *  on an empty line — there is no mode to point at yet. Same span+hidden
   *  pattern as the sidebar toggle, so createIcons' SVGs just sit inside. */
  function setPromptMode(mode: 'none' | 'route' | 'search' | 'expr'): void {
    // only the glyph toggles — the container keeps its slot even with none
    // showing, so the line's text never shifts when the icon appears
    for (const el of promptMode.children) {
      (el as HTMLElement).hidden = el.getAttribute('data-mode') !== mode;
    }
  }

  /** Mirror the input's text into the highlight layer behind it, wrapping the
   *  unknown route token in a red pill. The layer is transparent text, so
   *  the input's own glyphs stay the visible ones; only scroll position and
   *  the token's character range have to line up. */
  function renderRouteHighlight(
    text: string,
    bad: readonly { index: number }[],
  ): void {
    // parseRoute numbers tokens over the trimmed split — the same order and
    // spans as every `\S+` run in the raw text
    const spans: { start: number; len: number }[] = [];
    for (const m of text.matchAll(/\S+/g))
      spans.push({ start: m.index, len: m[0].length });
    const ranges = bad
      .map(({ index }) => spans[index])
      .filter((s): s is { start: number; len: number } => s !== undefined);
    renderHighlight(text, ranges);
  }

  /** Mirror the input's text into the highlight layer behind it, wrapping the
   *  marked character ranges in a route-red pill. The layer is transparent
   *  text, so the input's own glyphs stay the visible ones; only scroll
   *  position and the ranges have to line up. */
  function renderHighlight(
    text: string,
    bad: readonly { start: number; len: number }[],
  ): void {
    routeHl.textContent = '';
    if (bad.length === 0) return;
    let last = 0;
    for (const { start, len } of bad) {
      if (start < last) continue;
      routeHl.append(document.createTextNode(text.slice(last, start)));
      const pill = document.createElement('span');
      pill.className = 'bad';
      pill.textContent = text.slice(start, start + len);
      routeHl.append(pill);
      last = start + len;
    }
    routeHl.append(document.createTextNode(text.slice(last)));
    routeHl.scrollLeft = routeInput.scrollLeft;
  }

  // the highlight layer scrolls with the input when the line is wider than the box
  routeInput.addEventListener(
    'scroll',
    () => {
      routeHl.scrollLeft = routeInput.scrollLeft;
    },
    { signal },
  );

  /** Drop whatever the prompt box put on the map: plane switches and reloads do it. */
  function clearRoutePrompt(): void {
    window.clearTimeout(routeTimer);
    routeInput.value = '';
    closePromptSearch();
    closePromptHelp();
    setRouteLab('');
    renderRouteHighlight('', []);
    view.setRoute(null);
    state.routeOrigin = null;
    lineHadRoute = false;
    view.setRouteStart(null);
  }

  routeInput.addEventListener(
    'input',
    () => {
      // typing ends the browsing: the edited line becomes the new draft base
      histCursor = -1;
      searchPaused = false; // … and resumes the search list
      // the search mode answers at once (the index scan is a fraction of a
      // millisecond); route and equation stay debounced
      if (routeInput.value.startsWith('/')) {
        scheduleSession();
        // a former equation's error must not linger over the search ("dagus"
        // shows its parse error, "/dagus" opens the popover — the label steps aside)
        closePromptHelp();
        setRouteLab('');
        renderRouteHighlight('', []);
        setPromptMode('search'); // this branch returns before the debounced applyRouteInput
        renderPromptSearch();
        return;
      }
      // `$` opens the formula cheat sheet at once, like the search does — the
      // name list is a scan, not a parse, so it needs no debounce either
      if (!isRouteInput(routeInput.value) && helpToken(routeInput.value)) {
        scheduleSession();
        setRouteLab('');
        renderRouteHighlight('', []);
        setPromptMode('expr');
        renderPromptHelp();
        return;
      }
      // `REGION.` opens the attribute list at once too — and only while the word
      // behind the dot is not yet an attribute: a finished `REGION.Bauern` is a
      // formula, its Enter is the commit, and the list must not stand in its way
      if (
        regionHelpOpen(routeInput.value) &&
        routeInput.value !== promptHelpDismissed
      ) {
        scheduleSession();
        closePromptSearch(); // the attribute list takes the popover slot
        setRouteLab('');
        renderRouteHighlight('', []);
        setPromptMode('expr');
        renderPromptHelp();
        return;
      }
      closePromptHelp(); // typing moved the line off `$` or `REGION.`
      // a `/name` token mid-line opens the list at once too — the index scan is
      // a fraction of a millisecond, and a debounced open would let Enter pick
      // from a stale list (the line itself still draws debounced)
      if (routeNameToken(routeInput.value)) renderPromptSearch();
      scheduleRouteInput();
    },
    { signal },
  );
  promptBox.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      window.clearTimeout(routeTimer); // the pending tick must not land after the commit
      const text = routeInput.value;
      // search lines keep their Enter (jump); the calculator's and the route
      // line's Enter are commits: the answer becomes `ans` and the line
      // clears, so the next formula starts clean
      if (!text.trim()) {
        // Enter on the empty line clears the saved answer: the thread goes with
        // it, and an empty line is no mistake — nothing flashes
        answerStack.length = 0;
        updateAnsLine();
        applyRouteInput(); // chip, highlight and chain reset with the empty line
        scheduleSession(); // … and the cleared answer is what a reload restores
        return;
      }
      if (text.startsWith('/')) {
        applyRouteInput();
        return;
      }
      if (!isRouteInput(text) && helpToken(text)) {
        // `$` is the help token, not a formula: Enter (re)opens the list — with
        // the popover open the keydown handler took this Enter already
        renderPromptHelp();
        return;
      }
      if (regionHelpOpen(text) && text !== promptHelpDismissed) {
        // the `REGION.` list works like the `$` sheet: Enter (re)opens it — and
        // after an Esc it stays dismissed, so Enter commits the line instead
        renderPromptHelp();
        return;
      }
      if (isRouteInput(text)) {
        const route = parseRoute(text, startCell() ?? { x: 0, y: 0 });
        // a `/`-token is the search, not an error: Enter neither commits nor flashes
        if (route?.stoppedAt?.token.startsWith('/')) return;
        if (route?.stoppedAt) {
          // an unknown token ends the route: Enter refuses to commit a line it
          // cannot read to the end — nothing clears, the flash says why
          flashPromptBox();
          return;
        }
        if (route) {
          // a route's answer is its length: `route o o` commits ans = 2
          pushAnswer(text, route.steps.length);
          // the leg is done: its target is selected, the next route starts there
          const target = startCell()
            ? regionOn(route.end.x, route.end.y)
            : undefined;
          routeInput.value = '';
          state.routeOrigin = null;
          lineHadRoute = false;
          applyRouteInput(); // the empty line takes the arrows and the chain with it
          // the chip empties with the line — the answer stack carries the answer
          scheduleSession();
          pushHistory(text);
          histCursor = -1;
          updateAnsLine();
          if (target) view.selectRegion(target);
          return;
        }
      }
      const expr = evaluateExpression(text, exprVars());
      if (!expr.ok) {
        flashPromptBox(); // the chip says why, the flash says where
        applyRouteInput(); // a typo stays in the box until it is fixed
        return;
      }
      pushAnswer(text, expr.value);
      routeInput.value = '';
      applyRouteInput(); // the empty line resets chip, highlight and chain
      // the chip empties with the line — the answer stack carries the answer
      scheduleSession(); // … and the empty box is what a reload restores
      pushHistory(text);
      histCursor = -1;
      updateAnsLine();
    },
    { signal },
  );

  /**
   * The name search index: every named region of the report plus the named
   * islands of the plane on screen, queried by the prompt box's `/` popover.
   * The index is rebuilt when a map opens or the plane changes; the query
   * itself runs over a few thousand entries, so it needs no debounce.
   */
  let placeIndex: SearchIndex = emptySearchIndex();

  function rebuildSearchIndex(): void {
    placeIndex = state.summary
      ? buildSearchIndex(state.summary.regions, view.islandMap.labels)
      : emptySearchIndex();
  }

  /** Island glyph leading a result row: a mountain. Regions instead lead with the
   *  terrain tile icon of the terrain panel, so they have no glyph here. */
  const ISLAND_GLYPH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">' +
    '<path d="M2.5 19 L9 6.5 L13 13 L16 8 L21.5 19 Z"/></svg>';

  /**
   * Paint an element as a terrain swatch in the current map style: the terrain
   * colour, with the csmapfx tile on top in „Klassisch" once the sprites are
   * loaded — shared by the legend rows and the search results.
   */
  /**
   * The place name with the literal (case-insensitive) query span wrapped in a
   * `.hl` accent mark — T3-style feedback of *why* a row matched. Umlaut-folded
   * or fuzzy hits have no literal span and stay plain.
   */
  function appendHighlightName(
    el: HTMLElement,
    name: string,
    query: string,
  ): void {
    const q = query.trim().toLowerCase();
    const i = q ? name.toLowerCase().indexOf(q) : -1;
    if (i < 0 || q.length === 0) {
      el.textContent = name;
      return;
    }
    el.append(
      name.slice(0, i),
      Object.assign(document.createElement('span'), {
        className: 'hl',
        textContent: name.slice(i, i + q.length),
      }),
      name.slice(i + q.length),
    );
  }

  /**
   * One result row: the leading icon (terrain swatch for regions, mountain for
   * islands), the name and the kind label — the prompt box's search popover.
   */
  function hitRow(
    hit: SearchHit,
    active: boolean,
    query: string,
    onPick: (place: Place) => void,
    onJump?: (place: Place) => void,
  ): HTMLLIElement {
    const place = hit.place;
    const li = document.createElement('li');
    li.classList.add(place.kind); // 'region' or 'island' — drives the type color below
    if (active) li.classList.add('active');
    let ic: HTMLElement;
    if (place.kind === 'region') {
      const sw = terrainSwatch();
      applyTerrainSwatch(sw.fill, place.region.terrain); // the terrain panel's icon
      ic = sw.root;
    } else {
      ic = document.createElement('span');
      ic.className = 'ic';
      ic.innerHTML = ISLAND_GLYPH; // static markup of our own, never the name
    }
    ic.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'name';
    appendHighlightName(name, place.name, query);
    const kind = document.createElement('span');
    kind.className = 'kind';
    if (place.kind === 'region') {
      const r = place.region;
      // the island the region sits on (after the `Insel` flood and renames) —
      // only from the plane on screen: the island map is per-plane, and a hit
      // on another plane may share the x,y with an unrelated island here
      const island =
        r.plane === view.currentPlane ? view.islandNameAt(r) : undefined;
      // no `Region` type prefix — the terrain swatch and the row colour carry
      // the type; the kind is just the island and the coordinates
      const parts: string[] = [];
      if (r.plane !== 0) parts.push(`Ebene ${r.plane}`);
      if (island) parts.push(island);
      parts.push(`(${r.x},${r.y})`);
      kind.textContent = parts.join(' · ');
    } else {
      // no `Insel` type prefix — the glyph and the bold row carry it
      kind.textContent = `${place.cells} Hex`;
    }
    // typo-tolerant hits are marked, so a fuzzy match never looks like a real name
    if (hit.distance !== undefined) kind.textContent = `≈ ${kind.textContent}`;
    // the route distance is **not** computed here — thirty per-row A* searches
    // blocked the thread. updateActiveRowDistance appends it to the active row
    // only; the base text (with the ≈ mark) is kept there for that.
    kind.dataset['kindBase'] = kind.textContent;
    li.append(ic, name, kind);
    // a row click is a pick, not a click-away: keep the input focused (the <li>
    // is not focusable, so a plain click would blur it) — otherwise the blur
    // handler closes the popover 150 ms later even when the pick failed. A
    // successful pick closes via insertHitLeg itself; a „Kein Weg“ pick must
    // leave the list open, exactly like Enter does.
    li.addEventListener('mousedown', (event) => event.preventDefault());
    // a plain click appends the hit's leg to the line; Shift+click jumps to the
    // region — the mouse counterpart of Shift+Enter. Jumping works with or
    // without a selection; appending flashes when no selection anchors the leg.
    li.addEventListener('click', (event) => {
      if (event.shiftKey && onJump) onJump(place);
      else onPick(place);
    });
    return li;
  }

  /** The „keine Treffer“ / „… und N weitere“ tail row of a result list. */
  function appendSearchTail(
    list: HTMLUListElement,
    shown: number,
    total: number,
  ): void {
    if (!shown) {
      const none = document.createElement('li');
      none.className = 'none';
      none.textContent = 'keine Treffer';
      list.append(none);
    } else if (total > shown) {
      const more = document.createElement('li');
      more.className = 'more';
      more.textContent = `… und ${total - shown} weitere`;
      list.append(more);
    }
  }

  /**
   * Jump to a hit: a region gets selected (and its plane switched first when the
   * hit is on another one), an island only frames its landmass — an island is no
   * region, so the selection is dropped rather than faked.
   */
  /**
   * The prompt box's name search (T3-style): a line that starts with `/` turns
   * the box into a search — the text after the slash runs over the name index
   * and the result box (`#promptsearch`) opens above the
   * pill. A `/name` token **inside** a route line (`ROUTE O /Festland`) opens
   * the same list for the token being typed. ↑/↓ selects, **Enter appends the
   * hit's route leg to the line** (`insertHitLeg`, the way a Shift+click
   * does; with no selection the hit is jumped to instead), **Shift+Enter
   * jumps to the region** (`jumpToHit`), Esc clears the query — or, mid-line,
   * drops just the token; losing the `/`, a blur or a `Schließen` closes the
   * box. `/` collides with nothing: routes start with `NACH`/`ROUTE`, and a
   * `/` inside an equation (`12/2`) is no trigger.
   */
  let promptSearchHits: SearchHit[] = [];
  let promptSearchActive = -1;
  /** the box text the open list was rendered for — Enter refuses a stale list */
  let promptSearchFor = '';
  /** a jump keeps the line but pauses the list: the new selection re-parses
   *  the line, and the popover must not pop back up over the map the user
   *  just jumped to — the next keystroke (or ⌘/) resumes it */
  let searchPaused = false;

  function closePromptSearch(): void {
    promptSearchWrap.hidden = true;
    promptSearchHits = [];
    promptSearchActive = -1;
    clearSearchPreview();
  }

  /** The route distance the active search row shows: from the chain's current start (the
   *  line's end, or the selection — the same anchor the preview uses) to the
   *  hit's goal. A whole route reads „N Hex“ (exact). A **partial path** (no way
   *  through, or the A* budget spent) is not silent — the row shows the true
   *  distance's lower bound as „≥N Hex“, the `≥` marking that the goal lies at N
   *  or beyond (the search proved it reached N-1). Null only when there is no
   *  anchor or the goal sits on another plane. */
  async function rowRouteHex(hit: SearchHit): Promise<string | null> {
    const anchor = routeStart();
    if (!anchor) return null;
    const resolved = resolvePlaceGoal(hit.place);
    if (!resolved.ok) return null;
    if (resolved.goal.x === anchor.x && resolved.goal.y === anchor.y)
      return '0 Hex';
    const res = await computeRouteAsync(
      anchor,
      resolved.goal,
      false,
      ROW_EXPAND_BUDGET,
    );
    if (res.ok) return `${res.path.length - 1} Hex`;
    // Teilpfad / Budget erschöpft: „≥N Hex“, N = reach+1 — lower bound on the true distance.
    if (res.partial) return `≥${res.partial.cells.length} Hex`;
    return null;
  }

  function renderPromptSearch(): void {
    const text = routeInput.value;
    promptSearchFor = text;
    const query = text.startsWith('/')
      ? text.slice(1)
      : (routeNameToken(text)?.slice(1) ?? '');
    promptSearch.innerHTML = '';
    promptSearchWrap.hidden = !query.trim(); // a lone `/` shows no box yet
    if (promptSearchWrap.hidden) {
      promptSearchHits = [];
      promptSearchActive = -1;
      clearSearchPreview();
      return;
    }
    const { hits, total } = searchPlaces(placeIndex, query, 30);
    promptSearchHits = hits;
    promptSearchActive = hits.length ? 0 : -1;
    for (const [i, hit] of hits.entries())
      promptSearch.append(
        hitRow(hit, i === promptSearchActive, query, insertHitLeg, jumpToHit),
      );
    appendSearchTail(promptSearch, hits.length, total);
    // only the active row pays for a distance: thirty per-row A* searches used
    // to block the thread on every render — ↑/↓ moves the single computation
    updateActiveRowDistance();
    // the key-hint footer is static markup below the scrolling list (#promptsearchwrap)
    updateSearchPreview();
  }

  function markPromptSearchActive(): void {
    const rows = promptSearch.children;
    for (let i = 0; i < rows.length; i++)
      rows[i]?.classList.toggle('active', i === promptSearchActive);
    rows[promptSearchActive]?.scrollIntoView({ block: 'nearest' });
  }

  /**
   * The distance is computed for the **active row only** — thirty per-row A*
   * searches per render used to block the thread. The base kind text lives in
   * `dataset.kindBase`, so the distance is appended to (or stripped from) the
   * active row without rebuilding the list; ↑/↓ and a fresh render move it.
   */
  let rowToken = 0;

  async function updateActiveRowDistance(): Promise<void> {
    for (const el of promptSearch.querySelectorAll<HTMLElement>('.kind'))
      el.textContent = el.dataset['kindBase'] ?? '';
    const hit = promptSearchHits[promptSearchActive];
    const kind =
      promptSearch.children[promptSearchActive]?.querySelector<HTMLElement>(
        '.kind',
      );
    if (!hit || !kind) return;
    const base = kind.dataset['kindBase'] ?? '';
    const token = ++rowToken;
    const dist = await rowRouteHex(hit);
    if (token !== rowToken) return; // stale: a newer ↑/↓ or render won
    kind.textContent = base;
    if (dist) {
      // the route distance is set apart in route red, not crammed into the
      // muted kind string — the eye finds it at a glance. The route glyph in
      // front of it is pure CSS (.dist::before), so no DOM/icon churn per row.
      kind.append(document.createTextNode(' · '));
      const d = document.createElement('span');
      d.className = 'dist';
      d.textContent = dist;
      kind.append(d);
    }
  }

  /**
   * Live preview inside the `/` popover: while the box is open and a region on
   * this plane is selected, the active hit draws its route like the hover
   * preview does — ↑/↓ redraws it, Alt redraws it in sea mode. While the
   * popover is open the search owns the preview; the map hover stands down.
   */
  let searchPreviewOn = false;

  function clearSearchPreview(): void {
    if (!searchPreviewOn) return;
    searchPreviewOn = false;
    view.setPreview(null);
    // the popover's preview is over — the chip loses its delta (a hover preview
    // may set a new one on the next pointer move)
    previewHexes = null;
    renderRouteLab();
  }

  let searchToken = 0;

  async function updateSearchPreview(): Promise<void> {
    const place = promptSearchWrap.hidden
      ? undefined
      : promptSearchHits[promptSearchActive]?.place;
    const from = routeStart();
    const resolved = place && from ? resolvePlaceGoal(place) : null;
    const token = ++searchToken;
    const res =
      resolved?.ok && from
        ? await computeRouteAsync(
            from,
            resolved.goal,
            altHeld,
            PREVIEW_MAX_EXPAND,
          )
        : null;
    if (token !== searchToken) return; // stale: a newer ↑/↓ or key won
    if (res?.ok) {
      pinnedStatus = null; // a fresh sketch supersedes the pinned message
      view.setPreview(res.path, res.mode);
      searchPreviewOn = true;
      previewHexes = res.path.length - 1; // the chip's „+N Regionen“ delta
      renderRouteLab();
    } else if (res?.partial) {
      // no way through — show how far the closest mode got (red ✕ at the end)
      pinnedStatus = null; // a fresh sketch supersedes the pinned message
      view.setPreview(res.partial.cells, res.partial.mode, res.partial.end);
      searchPreviewOn = true;
      // the chip must not claim a „+N“ for an unreachable goal
      previewHexes = null;
      renderRouteLab();
    } else {
      view.setPreview(null);
      searchPreviewOn = false;
      previewHexes = null;
      renderRouteLab();
    }
  }

  routeInput.addEventListener(
    'keydown',
    (event) => {
      if (!promptHelpWrap.hidden) {
        helpKeys(event); // the `$` cheat sheet keeps the arrows and Enter for itself
        return;
      }
      if (promptSearchWrap.hidden) {
        historyKeys(event); // calculator/route mode: ↑/↓ walk the committed lines
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!promptSearchHits.length) return;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        promptSearchActive =
          (promptSearchActive + step + promptSearchHits.length) %
          promptSearchHits.length;
        markPromptSearchActive();
        updateActiveRowDistance();
        updateSearchPreview();
      } else if (event.key === 'Enter') {
        event.preventDefault(); // pick the hit — the form must not submit
        // a list rendered for an older line must not feed the pick: refresh and
        // let the next Enter do the work
        if (routeInput.value !== promptSearchFor) {
          renderPromptSearch();
          return;
        }
        const place = promptSearchHits[promptSearchActive]?.place;
        if (event.shiftKey) {
          // Shift+Enter is the explicit jump to a region — with or without a
          // selection
          if (place) jumpToHit(place);
        } else if (place) {
          // a plain Enter appends the hit's leg to the line — the box is the
          // answer; insertHitLeg flashes when no selection anchors the leg
          insertHitLeg(place);
        } else if (!startCell()) {
          // no hit to pick and no selection to anchor on: the box flashes so
          // the dead Enter is not silent — jumping is Shift+Enter's job now
          flashPromptBox();
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        const text = routeInput.value;
        if (text.trimStart().startsWith('/')) {
          routeInput.value = '';
        } else {
          // mid-line: drop the name token being typed, keep the route line
          const tokens = text.trim().split(/\s+/);
          for (let i = tokens.length - 1; i >= 1; i--)
            if (tokens[i]!.startsWith('/') && tokens[i]!.length > 1) {
              tokens.splice(i, 1);
              break;
            }
          routeInput.value = tokens.join(' ');
        }
        renderPromptSearch(); // closes the box (the token is gone)
        scheduleRouteInput(); // reparse the line without it
        scheduleSession();
      }
    },
    { signal },
  );

  // clicking into the map blurs the input: close the popovers shortly after —
  // but late enough that a row click still lands.
  routeInput.addEventListener(
    'blur',
    () => {
      window.setTimeout(() => {
        if (document.activeElement !== routeInput) {
          closePromptSearch();
          closePromptHelp();
        }
      }, 150);
    },
    { signal },
  );

  /**
   * The `$` cheat sheet: a `$` anywhere in a non-route line turns the box into
   * a query over the formula's own vocabulary — every function (signature +
   * hint), the constants `pi` and `e`, and the variables `ans`/`x`/`y`/`plane`
   * **with a gloss and their current values** — so discoverability is the list
   * itself. The token is the **last** `$` in the line (the one being typed):
   * `1+$sq` queries `sq` and Enter replaces just that token, so `sqrt(` lands
   * mid-formula (`1+sqrt(`) and the rest of the line stays. The rows share the
   * search popover's `.hits` look; ↑/↓ selects, **Enter replaces the `$` token
   * with the pick** (a function as `name(`, the caret inside the parens; a
   * constant or variable as its name), Esc drops the token and keeps whatever
   * follows it. The calculator glyph in the mode slot opens the same list over
   * the untouched line (browse mode): there Enter inserts at the cursor
   * instead, and any typing closes it again. `$` collides with nothing — it is
   * no grammar character; a route line keeps its `$` as the unknown token it
   * is (the walk stays drawn there).
   */
  type HelpRow = { label: string; detail: string; insert: string };

  /**
   * The `$` token the sheet is open for: the **last** `$` in the line plus the
   * word behind it — leading spaces skipped, so `$ ans` queries `ans` like
   * `/ ritus` does. `end` is where the word ends (the replace range for the
   * pick, Esc's cut). `null` when the line holds no `$` — the glyph's browse
   * mode. Route lines never get here (the caller checks `isRouteInput` first).
   */
  function helpToken(
    text: string,
  ): { start: number; end: number; query: string } | null {
    const start = text.lastIndexOf('$');
    if (start < 0) return null;
    const m = /^[ \t]*(\S*)/.exec(text.slice(start + 1)) ?? [];
    return {
      start,
      end: start + 1 + (m[0]?.length ?? 0),
      query: m[1] ?? '',
    };
  }

  /**
   * The `REGION.` token the autocomplete completes: the **last** `region.` in
   * the line (any case — the bracket form `REGION[x,y]` does not contain it,
   * so it never triggers) plus the attribute word behind it. `start` is where
   * the word begins — the pick replaces the word, the `region.` prefix stays —
   * `end` where it ends. `null` when the line holds no `REGION.`.
   */
  function regionToken(
    text: string,
  ): { start: number; end: number; query: string } | null {
    const at = text.toLowerCase().lastIndexOf('region.');
    if (at < 0) return null;
    const prev = text[at - 1] ?? '';
    if (/[a-zäöüß0-9]/i.test(prev)) return null; // the tail of a longer word
    const start = at + 'region.'.length;
    const m = /^[a-zäöüß]*/i.exec(text.slice(start)) ?? [];
    const query = m[0] ?? '';
    return { start, end: start + query.length, query };
  }

  /**
   * Should the box open the `REGION.` attribute list for this line? A
   * selection to read the tags from, a `REGION.` token whose word is **not yet
   * an attribute**, and at least one tag under the filter — a finished
   * `REGION.Bauern` is a formula and keeps its Enter as the commit, and a word
   * with no match (`REGION.Käse`) leaves the line to its error chip.
   */
  function regionHelpOpen(text: string): boolean {
    if (state.selected === null || isRouteInput(text)) return false;
    const region = regionToken(text);
    if (region === null) return false;
    const tags = exprVars().region;
    if (regionHasAttr(tags, region.query)) return false;
    return regionAttrMatches(tags, region.query).length > 0;
  }

  let promptHelpRows: HelpRow[] = [];
  let promptHelpActive = -1;
  /** the box text the open list was rendered for — Enter refuses a stale list */
  let promptHelpFor = '';
  /** which list is open: the `$` sheet, or the selection's `REGION.` tags */
  let promptHelpMode: 'sheet' | 'region' = 'sheet';
  /** the box text Esc dismissed — it stays dismissed until the line changes */
  let promptHelpDismissed = '';

  function closePromptHelp(): void {
    promptHelpWrap.hidden = true;
    promptHelpRows = [];
    promptHelpActive = -1;
    promptHelpMode = 'sheet';
  }

  /** The rows for a `$` query: variables first — they are the ones worth
   *  seeing *with* their value — then the catalog from `expr.ts`, the same
   *  table the parser's function list derives from. The filter runs over the
   *  signature (variables over their name alone) and over the hint from three
   *  characters on, so „wurzel“ finds sqrt while a lone „e“ matches only
   *  names. */
  function helpRowsFor(query: string): HelpRow[] {
    const vars = exprVars();
    const rows: HelpRow[] = [];
    const push = (
      label: string,
      detail: string,
      insert: string,
      matchDetail = true,
    ): void => {
      if (query) {
        const hit =
          label.toLowerCase().includes(query) ||
          (matchDetail &&
            query.length >= 3 &&
            detail.toLowerCase().includes(query));
        if (!hit) return;
      }
      rows.push({ label, detail, insert });
    };
    // the variables lead with a short gloss, then their live value — the list
    // teaches what they are, not just that they exist
    const varGloss: Record<string, string> = {
      ans: 'letzte Antwort',
      x: 'X der Auswahl',
      y: 'Y der Auswahl',
      plane: 'Ebene der Auswahl',
    };
    for (const name of EXPR_VARIABLES) {
      const v = vars[name as ScalarVar];
      push(
        name,
        v === undefined
          ? `${varGloss[name] ?? name} — ${name === 'ans' ? 'nicht gesetzt' : 'ohne Auswahl'}`
          : `${varGloss[name] ?? name} = ${formatValue(v)}`,
        name,
        false,
      );
    }
    // REGION sits with the variables, not in the catalog: it is no value but a
    // path into the CR, and the pick lands as `REGION.` for the attribute to
    // follow — the one construct worth showing before it is typed
    push(
      'REGION.<Attribut>',
      state.selected
        ? 'CR-Werte der Auswahl — z. B. REGION.Bauern'
        : 'CR-Werte der Auswahl — ohne Auswahl; auch REGION[x,y].<Attribut>',
      'REGION.',
      false,
    );
    for (const entry of EXPR_HELP)
      push(
        entry.sig,
        entry.hint,
        entry.kind === 'function' ? `${entry.name}(` : entry.name,
      );
    return rows;
  }

  /** The rows for a `REGION.` query: the selection's tags with their values —
   *  the list answers „was hat diese Region?“ while the word is typed. The
   *  names fold like the lookups, so „bäume“ finds `Bäume` too. */
  function regionHelpRows(query: string): HelpRow[] {
    return regionAttrMatches(exprVars().region, query).map((tag) => ({
      label: tag.name,
      detail: `= ${formatValue(tag.value)}`,
      insert: tag.name,
    }));
  }

  function renderPromptHelp(): void {
    const text = routeInput.value;
    promptHelpFor = text;
    promptHelpDismissed = '';
    // the `$` sheet leads; a `REGION.` word lists the selection's tags instead
    const help = helpToken(text);
    const region =
      help === null && regionHelpOpen(text) ? regionToken(text) : null;
    promptHelpMode = region === null ? 'sheet' : 'region';
    const query = (region?.query ?? help?.query ?? '').trim().toLowerCase();
    promptHelpWrap.hidden = false;
    promptHelp.innerHTML = '';
    const rows =
      promptHelpMode === 'region' ? regionHelpRows(query) : helpRowsFor(query);
    promptHelpRows = rows;
    promptHelpActive = rows.length ? 0 : -1;
    for (const [i, row] of rows.entries())
      promptHelp.append(helpRow(row, i === promptHelpActive));
    // the region list only opens with at least one match (regionHelpOpen), so
    // an empty list here is always the `$` sheet's "keine Treffer"
    if (!rows.length) appendSearchTail(promptHelp, 0, 0);
  }

  /** One cheat-sheet row: the signature (mono, via `#prompthelp .name`) and
   *  the hint or live value as the muted kind label. */
  function helpRow(row: HelpRow, active: boolean): HTMLLIElement {
    const li = document.createElement('li');
    if (active) li.classList.add('active');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = row.label;
    const kind = document.createElement('span');
    kind.className = 'kind';
    kind.textContent = row.detail;
    li.append(name, kind);
    li.addEventListener('click', () => {
      promptHelpActive = promptHelpRows.indexOf(row);
      insertHelpEntry();
    });
    return li;
  }

  function markPromptHelpActive(): void {
    const rows = promptHelp.children;
    for (let i = 0; i < rows.length; i++)
      rows[i]?.classList.toggle('active', i === promptHelpActive);
    rows[promptHelpActive]?.scrollIntoView({ block: 'nearest' });
  }

  /** Enter/click on a row: the `$` token is the query, so the pick replaces
   *  it (a function arrives as `name(`, the caret inside the parens); in
   *  browse mode the pick inserts at the cursor and the line stays. */
  function insertHelpEntry(): void {
    const row = promptHelpRows[promptHelpActive];
    if (!row) return;
    const text = routeInput.value;
    // the region list replaces the word behind `REGION.` (the prefix stays);
    // the sheet replaces its whole `$` token; browse mode inserts at the caret
    const help = promptHelpMode === 'sheet' ? helpToken(text) : null;
    const region = promptHelpMode === 'region' ? regionToken(text) : null;
    let caret: number;
    if (help) {
      // the `$token` is the query — the pick replaces it in place, mid-formula
      // or at the line's start, and the rest of the line stays behind
      const rest = text.slice(help.end).replace(/^[ \t]+/, '');
      routeInput.value =
        text.slice(0, help.start) + row.insert + (rest ? ` ${rest}` : '');
      caret = help.start + row.insert.length;
    } else if (region) {
      routeInput.value =
        text.slice(0, region.start) + row.insert + text.slice(region.end);
      caret = region.start + row.insert.length;
    } else {
      const at = routeInput.selectionStart ?? text.length;
      routeInput.value =
        text.slice(0, at) +
        row.insert +
        text.slice(routeInput.selectionEnd ?? at);
      caret = at + row.insert.length;
    }
    closePromptHelp();
    // focus and caret before the reparse: a row click blurred the box, and
    // applyRouteInput's popovers belong to the *focused* box — focused now,
    // the `REGION.` list can open on the text this pick just landed
    routeInput.focus();
    routeInput.setSelectionRange(caret, caret);
    applyRouteInput();
    scheduleSession();
  }

  function helpKeys(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!promptHelpRows.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      promptHelpActive =
        (promptHelpActive + step + promptHelpRows.length) %
        promptHelpRows.length;
      markPromptHelpActive();
    } else if (event.key === 'Enter') {
      event.preventDefault(); // pick — the form must not submit
      // a list rendered for an older line must not feed the pick
      if (routeInput.value !== promptHelpFor) {
        renderPromptHelp();
        return;
      }
      if (promptHelpRows.length) insertHelpEntry();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (promptHelpMode === 'region') {
        // dismiss the list for the line as it stands — the `REGION.` word
        // stays, and Enter still commits whatever the line says
        promptHelpDismissed = routeInput.value;
      } else {
        // drop the `$` token, keep the line around it — it survives
        const text = routeInput.value;
        const help = helpToken(text);
        if (help) {
          const after = /[ \t]/.test(text[help.end] ?? '')
            ? help.end + 1
            : help.end;
          routeInput.value = text.slice(0, help.start) + text.slice(after);
        }
      }
      closePromptHelp();
      applyRouteInput();
      scheduleSession();
    }
  }

  // The calculator glyph is the cheat sheet's door: it opens the list over the
  // untouched line (browse mode — the token `$` stays the typed trigger). The
  // glyph only shows in formula mode, where the click cannot collide with the
  // line's own parsing.
  promptMode.querySelector<HTMLElement>('[data-mode="expr"]')?.addEventListener(
    'click',
    () => {
      routeInput.focus();
      renderPromptHelp();
    },
    { signal },
  );

  /**
   * Auto navigation: a Shift+Enter on a search hit draws the shortest path
   * from the selected region to the hit — the open half of §7 csmapfx never
   * had (its `scout.cpp` evolves sea-scout walks, it does not route A→B).
   * **The mode follows the start cell** (`routeCost` per mode, see
   * `computeRouteCore`): a start on open water tries sea first, a start on land
   * tries land first, the other mode is the fallback — island hits route over
   * water automatically, and a land route to open water falls back to the sea
   * instead of cutting across a continent. Alt+Shift+Enter forces the sea
   * route. Only a sea route's goal cell is exempt (it ends by landing); the
   * start is seeded without a check (a sea route leaves from a coastal region;
   * an inland start finds no way out). Islands aim at the
   * landmass cell closest to the label's bounding-box centre. The path stays
   * until a plane switch or `Schließen`; a new selection does not
   * re-anchor it.
   */

  /**
   * The route search **on the route worker** — off the GUI thread, so a
   * pointermove or keystroke never blocks it. The terrain of the plane on screen
   * is posted to the worker on map load / plane switch (`postTerrain`); each
   * request carries an id and resolves with its outcome. The interactive previews
   * wrap this with a latest-wins token so a stale pointermove does not overwrite
   * a newer preview.
   */
  let routeWorker: Worker | null = null;
  let routeReqId = 0;
  const routePending = new Map<number, (outcome: RouteOutcome) => void>();

  function getRouteWorker(): Worker {
    if (!routeWorker) {
      routeWorker = new Worker(
        new URL('../worker/route-worker.ts', import.meta.url),
        { type: 'module' },
      );
      routeWorker.addEventListener(
        'message',
        (event: MessageEvent<{ id: number; outcome: RouteOutcome }>) => {
          const { id, outcome } = event.data;
          const resolve = routePending.get(id);
          if (resolve) {
            routePending.delete(id);
            resolve(outcome);
          }
        },
      );
    }
    return routeWorker;
  }

  /** Post the terrain of the plane on screen to the route worker. */
  function postTerrain(): void {
    if (!state.summary) return;
    const terrain = new Map<string, Terrain>();
    const plane = view.currentPlane;
    for (const r of state.summary.regions)
      if (r.plane === plane) terrain.set(`${r.x},${r.y}`, r.terrain);
    const harbors = new Set<string>();
    for (const r of state.summary.regions)
      if (r.plane === plane && r.harbor && isCompleteHarbor(r.harbor.size))
        harbors.add(`${r.x},${r.y}`);
    getRouteWorker().postMessage({ type: 'terrain', terrain, harbors });
  }

  function computeRouteAsync(
    from: HexPos,
    goal: HexPos,
    forceSea: boolean,
    maxExpand?: number,
  ): Promise<RouteOutcome> {
    const id = ++routeReqId;
    const ship = shipAt(from, currentRoute());
    return new Promise<RouteOutcome>((resolve) => {
      routePending.set(id, resolve);
      getRouteWorker().postMessage({
        type: 'route',
        id,
        from,
        goal,
        forceSea: forceSea || getWay().base === 'sea',
        forceLand: !forceSea && getWay().base === 'land',
        coast: getWay().coast,
        departure: ship.coast,
        boat: ship.boat,
        maxExpand,
      });
    });
  }

  /**
   * Status-line text when the calculator box cannot accept route tokens — an
   * equation or plain text: nothing committed may overtype it, so a Shift+click
   * against such a box does nothing and says so here. `allowSearch` keeps the
   * `/` line unblocked for Shift+Enter commits, which leave the query untouched;
   * a click has no such exemption, since appending tokens to a query would
   * overtype it.
   */
  function blockedBoxMessage(allowSearch: boolean): string | null {
    const box = routeInput.value.trim();
    if (!box || isRouteInput(box)) return null;
    if (allowSearch && box.startsWith('/')) return null;
    const cut = box.length > 24 ? `${box.slice(0, 24)}…` : box;
    return `Box blockiert durch „${cut}" — Route nicht angehängt`;
  }

  /**
   * A committed path becomes calculator text: an empty box gets `ROUTE O NO …`,
   * a box that already holds a route gets the tokens appended. An equation or
   * a `/` search stays untouched — nothing committed may overtype what is being
   * typed. The line reparses at once, so chip and calculator arrows follow.
   * The Shift+click append uses it.
   */
  function writeCommittedRouteToBox(path: HexPos[]): void {
    const tokens = pathToTokens(path);
    if (!tokens) return;
    // a trailing space: the next direction token can be typed straight on
    const text = routeInput.value;
    if (!text.trim()) routeInput.value = `ROUTE ${tokens} `;
    else if (isRouteInput(text))
      routeInput.value = `${text.replace(/\s+$/, '')} ${tokens} `;
    else return;
    applyRouteInput();
  }

  /**
   * Where a search hit leads a path: the region's own cell (only on the plane
   * on screen), or — for an island — the landmass cell nearest the label's
   * bounding-box centre. The failure reason is status-line-ready text.
   */
  function resolvePlaceGoal(
    place: Place,
  ): { ok: true; goal: HexPos } | { ok: false; reason: string } {
    if (place.kind === 'region') {
      const r = place.region;
      if (r.plane !== view.currentPlane)
        return {
          ok: false,
          reason: `${r.name} liegt auf Ebene ${r.plane} — Pfade gibt es nur innerhalb einer Ebene`,
        };
      return { ok: true, goal: { x: r.x, y: r.y } };
    }
    const cx = (place.minX + place.maxX) / 2;
    const cy = (place.minY + place.maxY) / 2;
    let best: HexPos | null = null;
    let bestD = Infinity;
    for (const lm of view.islandMap.landmasses)
      for (const c of lm.cells) {
        const p = cellCenter(c.x, c.y);
        const d = (p.px - cx) ** 2 + (p.py - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x: c.x, y: c.y };
        }
      }
    if (!best)
      return { ok: false, reason: `${place.name}: keine Landzelle gefunden` };
    return { ok: true, goal: best };
  }

  /**
   * The `/name` token a route line is waiting on: the **last** token that
   * starts with `/` — the one being typed. `null` when the line holds none (or
   * is not a route at all); a line that *starts* with `/` is the popover's own
   * query and never reaches here.
   */
  function routeNameToken(text: string): string | null {
    if (!isRouteInput(text)) return null;
    const tokens = text.trim().split(/\s+/);
    for (let i = tokens.length - 1; i >= 1; i--)
      if (tokens[i]!.startsWith('/')) return tokens[i]!;
    return null;
  }

  /**
   * Rewrites a route line whose `/name` tokens resolve: each name becomes the
   * direction tokens of its A* leg (the walk mirrored from `parseRoute` —
   * PAUSE does not move, an embedded NACH/ROUTE restarts at the selection),
   * the rest of the line passes through. The token the popover shows
   * (`targetToken`) resolves to `forcedPlace` — the hit the user picked —
   * while any other name token takes the best search hit. A plain unknown
   * token keeps the remainder as typed (`parseRoute` still stops and pills
   * it); a name that does not resolve reports why.
   */
  async function expandNamedRoute(
    text: string,
    targetToken: string | null,
    forcedPlace: Place | null,
  ): Promise<
    { expanded: true; text: string } | { expanded: false; fail: string }
  > {
    const start = startCell();
    if (!start) return { expanded: false, fail: 'Hex wählen' };
    const tokens = text.trim().split(/\s+/);
    const out: string[] = [tokens[0]!];
    let x = start.x;
    let y = start.y;
    let changed = false;
    for (let i = 1; i < tokens.length; i++) {
      const t = tokens[i]!;
      const up = t.toUpperCase();
      if ('PAUSE'.startsWith(up)) {
        out.push(t);
        continue;
      }
      if (up === 'NACH' || up === 'ROUTE') {
        x = start.x;
        y = start.y;
        out.push(t);
        continue;
      }
      if (t.startsWith('/')) {
        const query = t.slice(1);
        const place =
          t === targetToken && forcedPlace
            ? forcedPlace
            : query
              ? searchPlaces(placeIndex, query, 30).hits[0]?.place
              : undefined;
        if (!place)
          return {
            expanded: false,
            fail: query ? `${t}: keine Region` : `${t}: Name fehlt`,
          };
        const resolved = resolvePlaceGoal(place);
        if (!resolved.ok)
          return {
            expanded: false,
            fail: `${t}: ${resolved.reason.includes('Ebene') ? 'andere Ebene' : 'kein Weg'}`,
          };
        const leg = await searchRoute({ x, y }, resolved.goal, false);
        if (!leg) return { expanded: false, fail: '' };
        if (!leg.ok) {
          if (leg.partial)
            view.setGhost(leg.partial.cells, leg.partial.mode, leg.partial.end);
          return { expanded: false, fail: `${t}: kein Weg` };
        }
        const legTokens = pathToTokens(leg.path);
        if (legTokens) out.push(legTokens); // already there: nothing to append
        x = leg.path[leg.path.length - 1]!.x;
        y = leg.path[leg.path.length - 1]!.y;
        changed = true;
        continue;
      }
      const dir = directionOf(up);
      if (dir < 0) {
        out.push(...tokens.slice(i));
        break;
      }
      x += ROUTE_DIRS[dir]!.dx;
      y += ROUTE_DIRS[dir]!.dy;
      out.push(t);
    }
    return changed
      ? { expanded: true, text: out.join(' ') }
      : { expanded: false, fail: '' };
  }

  /**
   * Enter on a popover hit appends its route leg to the box the way
   * Shift+click does — the line is the answer: a leading `/` line is replaced
   * by `ROUTE <tokens>`, a mid-line `/name` token by its leg's direction
   * tokens (the rest of the line stays, other name tokens take the best
   * hit). With no selection there is nothing to anchor on, so the box flashes
   * instead — selecting a region (or Shift+Enter to jump) comes first.
   */
  function insertHitLeg(place: Place): void {
    enqueue(() => appendHitLeg(place));
  }

  async function appendHitLeg(place: Place): Promise<void> {
    const from = routeStart();
    if (!from) {
      // nothing to anchor the leg on: the box flashes instead of jumping —
      // Shift+Enter is the explicit jump to a region
      flashPromptBox();
      return;
    }
    const text = routeInput.value;
    if (!text.startsWith('/')) {
      // mid-line: the walk resolves every name token, the popover's to the pick
      const expansion = await expandNamedRoute(
        text,
        routeNameToken(text),
        place,
      );
      if (!expansion.expanded) {
        if (expansion.fail) showStatus(expansion.fail, true);
        return;
      }
      closePromptSearch();
      // a trailing space when the token was the line's end, so the next
      // direction token can be typed straight on
      const toks = text.trim().split(/\s+/);
      const atEnd = toks[toks.length - 1] === routeNameToken(text);
      routeInput.value = expansion.text + (atEnd ? ' ' : '');
      applyRouteInput(); // reparse: arrows, chip, chain and session follow
      return;
    }
    const resolved = resolvePlaceGoal(place);
    if (!resolved.ok) {
      showStatus(resolved.reason, true);
      return;
    }
    const res = await searchRoute(from, resolved.goal, altHeld);
    if (!res) return;
    if (!res.ok) {
      if (res.partial)
        view.setGhost(res.partial.cells, res.partial.mode, res.partial.end);
      const part = res.partial
        ? ` — Teilpfad ${res.partial.cells.length - 1} Hex markiert`
        : '';
      showStatus(`Kein Weg nach ${place.name}${part}`, true);
      return;
    }
    const leg = pathToTokens(res.path);
    closePromptSearch();
    routeInput.value = leg ? `ROUTE ${leg} ` : 'ROUTE ';
    applyRouteInput();
  }

  /**
   * Jump to a hit (Shift+Enter — the explicit jump; a plain Enter without a
   * selection flashes the box instead): the line stays the user's text, the
   * jump only pauses the list so the re-parse the new selection triggers does
   * not pop it back up over the map.
   */
  function jumpToHit(place: Place): void {
    closePromptSearch();
    // the line stays the user's text — the jump only pauses the list, so the
    // re-parse the new selection triggers does not pop it back up
    searchPaused = true;
    gotoPlace(place);
  }

  // Strg+Z (Cmd+Z) takes back the last target while the route tool is on
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.key.toLowerCase() !== 'z' ||
        view.overlayTool !== 'route' ||
        (event.target as Element).closest?.('input, textarea')
      )
        return;
      event.preventDefault();
      undoRoute();
    },
    { signal },
  );

  // Ctrl+F (Cmd+F on macOS) jumps into the calculator box instead of opening
  // the browser's find bar: the map is canvas pixels, not searchable text, so
  // "find" should reach the app's own input. Skipped with no map loaded — the
  // box is hidden, so the browser find is left to do its thing.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f')
        return;
      if (state.summary === null) return;
      event.preventDefault();
      routeInput.focus();
      routeInput.select();
    },
    { signal },
  );

  // Strg+/ (Cmd+/ on Apple) opens the prompt box's name search, the way Ctrl+F
  // does for the calculator box. Matched by physical key (event.code) so it
  // works on layouts where "/" needs a modifier; skipped with no map loaded —
  // the index would be empty.
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        (event.code !== 'Slash' && event.key !== '/')
      )
        return;
      if (state.summary === null) return;
      event.preventDefault();
      routeInput.value = '/';
      searchPaused = false; // the shortcut opens the list on purpose
      closePromptHelp(); // the search takes the box — the sheet steps aside
      renderPromptSearch();
      routeInput.focus();
    },
    { signal },
  );

  // The badges advertise the shortcut with the platform's modifier: ⌘ on Apple,
  // Strg elsewhere (the handlers accept both). Each field hosts exactly one kbd.
  const isApple = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
  const promptKbd = document.querySelector<HTMLElement>('#promptbox kbd');
  if (promptKbd && isApple) {
    promptKbd.textContent = '⌘F';
  }

  function clearRouteAnchor(): void {
    state.routeAnchor = null;
  }

  function clearSearchIndex(): void {
    placeIndex = emptySearchIndex();
  }

  function restorePrompt(
    route: string | undefined,
    ansStack: AnswerEntry[] | undefined,
    origin?: RouteOrigin,
  ): void {
    if (route !== undefined) routeInput.value = route;
    if (origin) state.routeOrigin = origin;
    applyRouteInput();
    if (ansStack) {
      answerStack = restoreAnswerStack(ansStack);
      updateAnsLine();
    }
  }

  function getPromptSession(): ReturnType<CalculatorUI['getPromptSession']> {
    return {
      route: routeInput.value,
      ansStack: answerStack,
      ...(state.routeOrigin ? { origin: state.routeOrigin } : {}),
    };
  }

  function dispose(): void {
    listeners.abort();
    window.clearTimeout(routeTimer);
    routeWorker?.terminate();
    routeWorker = null;
    routePending.clear();
    view.onHover = null;
    view.onShiftCommit = null;
    view.onRouteClick = null;
    view.setRouteStart(null);
  }

  return {
    dispose,
    showStatus,
    clearPreview,
    applyRouteInput,
    clearRoutePrompt,
    clearRouteAnchor,
    undoRoute,
    clearRoute,
    recomputeRoute,
    postTerrain,
    rebuildSearchIndex,
    clearSearchIndex,
    restorePrompt,
    getPromptSession,
  };
}
