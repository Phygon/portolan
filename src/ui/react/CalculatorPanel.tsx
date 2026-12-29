import { useAtomValue, useSetAtom } from 'jotai';
import {
  Calculator as CalculatorIcon,
  Route as RouteIcon,
  Search,
} from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { Region } from '../../model.ts';
import { snapshotId } from '../../persistence.ts';
import { flatColor } from '../../render/map-style.ts';
import type { MapView } from '../../render/map-view.ts';
import type { Place } from '../../search/search.ts';
import {
  hoveredRegionAtom,
  islandRenamesAtom,
  type LoadedReport,
  mapViewAtom,
  planeAtom,
  reportAtom,
  selectedRegionAtom,
} from '../../state.ts';
import type { AnswerEntry, CalculatorUI } from '../calculator.ts';
import { setupCalculatorUI } from '../calculator.ts';

export interface PromptSession {
  route: string;
  ansStack: AnswerEntry[];
}

/** Was beim Öffnen eines Berichts mit der Prompt-Zeile geschehen soll. */
export type PromptAction = {
  report: string;
  mode: 'restore' | 'keep' | 'clear';
  route?: string;
  ansStack?: AnswerEntry[];
};

export interface CalculatorHandle {
  getPromptSession: () => PromptSession;
  showStatus: (text: string, warn?: boolean) => void;
}

interface CalculatorPanelProps {
  action: PromptAction | null;
  onSessionChange: () => void;
  onGotoPlace: (place: Place) => void;
}

/**
 * React besitzt das Markup; die bereits getestete Prompt-Logik bleibt die
 * imperativen Ereignisse und die Kartenzeichnung. Der Controller lebt so
 * lange wie das MapView und wird nicht bei jeder Eingabe neu aufgebaut.
 */
export const CalculatorPanel = forwardRef<
  CalculatorHandle,
  CalculatorPanelProps
>(function CalculatorPanel({ action, onSessionChange, onGotoPlace }, ref) {
  const formRef = useRef<HTMLFormElement>(null);
  const controllerRef = useRef<CalculatorUI | null>(null);
  const handledActionRef = useRef<PromptAction | null>(null);
  const latestRef = useRef<{
    report: LoadedReport | null;
    selected: Region | null;
    view: MapView | null;
  }>({ report: null, selected: null, view: null });
  const sessionCallbackRef = useRef(onSessionChange);
  const gotoCallbackRef = useRef(onGotoPlace);
  const setHovered = useSetAtom(hoveredRegionAtom);

  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const selected = useAtomValue(selectedRegionAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const view = useAtomValue(mapViewAtom);
  latestRef.current = { report, selected, view };
  sessionCallbackRef.current = onSessionChange;
  gotoCallbackRef.current = onGotoPlace;

  useImperativeHandle(
    ref,
    () => ({
      getPromptSession: () =>
        controllerRef.current?.getPromptSession() ?? {
          route: '',
          ansStack: [],
        },
      showStatus: (text: string, warn = false) => {
        controllerRef.current?.showStatus(text, warn);
      },
    }),
    [],
  );

  useEffect(() => {
    const form = formRef.current;
    if (!form || !view) return;
    handledActionRef.current = null;
    const state = {
      get summary() {
        return latestRef.current.report?.summary ?? null;
      },
      get selected() {
        return latestRef.current.selected;
      },
      routeAnchor: null,
    };
    const terrainSwatch = () => {
      const root = document.createElement('span');
      root.className = 'ic swatch';
      const rim = document.createElement('span');
      rim.className = 'rim';
      const fill = document.createElement('span');
      fill.className = 'fill';
      root.append(rim, fill);
      return { root, fill };
    };
    const applyTerrainSwatch = (
      element: HTMLElement,
      terrain: Parameters<typeof flatColor>[1],
    ) => {
      element.style.background = flatColor(view.mapStyle, terrain);
      const tile =
        view.mapStyle === 'classic' ? view.sprites?.urlFor(terrain) : undefined;
      if (tile) {
        element.style.backgroundImage = `url("${tile}")`;
        element.style.backgroundSize = 'contain';
        element.style.backgroundRepeat = 'no-repeat';
      }
    };
    controllerRef.current = setupCalculatorUI({
      view,
      state,
      promptBox: form,
      scheduleSession: () => sessionCallbackRef.current(),
      gotoPlace: (place) => gotoCallbackRef.current(place),
      terrainSwatch,
      applyTerrainSwatch,
      onHover: (region) => setHovered(region),
    });
    // Die Legacy-Logik registriert Fenster- und Worker-Listener für die
    // App-Lebensdauer. MapView und dieses Panel haben denselben Lebenszyklus.
  }, [setHovered, view]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: plane, renames und selected sind die bewussten Atom-Trigger für die synchrone Karten-/Indexaktualisierung.
  useEffect(() => {
    // MapCanvas setzt die Daten in seinem eigenen Effekt. Ein Nullter Tick
    // sorgt dafür, dass Terrain, Inselindex und Route erst danach neu gelesen
    // werden — unabhängig von der Effekt-Reihenfolge von Parent und Child.
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const controller = controllerRef.current;
      if (!controller || !view) return;
      const reportId = report ? snapshotId(report) : null;
      controller.postTerrain();
      controller.rebuildSearchIndex();
      if (!reportId) {
        handledActionRef.current = null;
        controller.clearRoutePrompt();
        controller.restorePrompt('', []);
        controller.clearSearchIndex();
        controller.clearRouteAnchor();
        controller.clearPreview();
        view.clearGhost();
        return;
      }
      if (
        action &&
        action.report === reportId &&
        handledActionRef.current !== action
      ) {
        handledActionRef.current = action;
        if (action.mode === 'restore') {
          if (action.route === undefined) controller.clearRoutePrompt();
          controller.restorePrompt(action.route, action.ansStack ?? []);
        } else if (action.mode === 'clear') {
          controller.clearRoutePrompt();
          controller.restorePrompt('', []);
        }
      }
      controller.clearRouteAnchor();
      controller.clearPreview();
      view.clearGhost();
      controller.applyRouteInput();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [action, plane, renames, report, selected, view]);

  return (
    <form
      ref={formRef}
      id="promptbox"
      hidden={!report}
      aria-label="Taschenrechner, Route und Namenssuche"
    >
      <div id="ansline" hidden />
      <div id="promptsearchwrap" hidden>
        <ul id="promptsearch" className="hits" />
        <div className="hint">
          ↑↓ wählen · ⏎ als Weg einfügen · ⇧⏎ springen · Esc schließen
        </div>
      </div>
      <div id="prompthelpwrap" hidden>
        <ul id="prompthelp" className="hits" />
        <div className="hint">↑↓ wählen · ⏎ einfügen · Esc schließen</div>
      </div>
      <span id="promptmode" aria-hidden="true">
        <span data-mode="none" hidden />
        <span data-mode="route" hidden>
          <RouteIcon size={15} />
        </span>
        <span data-mode="search" hidden>
          <Search size={15} />
        </span>
        <span data-mode="expr" hidden>
          <CalculatorIcon size={15} />
        </span>
      </span>
      <div className="inputwrap">
        <div id="routehl" aria-hidden="true" />
        <input
          id="routeinput"
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="Formel, ROUTE … oder /Suche"
          aria-label="Taschenrechner oder Namenssuche"
        />
      </div>
      <output id="routelab" aria-live="polite" />
      <kbd className="shrink-0 text-xs text-muted">Strg+F</kbd>
    </form>
  );
});
