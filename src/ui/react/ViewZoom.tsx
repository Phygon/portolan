import { useAtomValue, useSetAtom } from 'jotai';
import { BoxDashed, Fullscreen, Route, TreePalm, Undo2 } from 'lucide-react';

import {
  hasRouteAtom,
  mapViewAtom,
  markedRegionsAtom,
  reportAtom,
  selectedRegionAtom,
  viewportAtom,
} from '../../state.ts';
import { Button, ButtonGroup, Tooltip } from './primitives.tsx';

/** Zurück, Ebene oder Markiertes einpassen und der Zoom, als Knopfgruppe neben „Ansicht“. */
export function ViewZoom() {
  const view = useAtomValue(mapViewAtom);
  const report = useAtomValue(reportAtom);
  const selected = useAtomValue(selectedRegionAtom);
  const viewport = useAtomValue(viewportAtom);
  const setViewport = useSetAtom(viewportAtom);
  const marked = useAtomValue(markedRegionsAtom).length;
  const hasRoute = useAtomValue(hasRouteAtom);
  const island = view?.islandAt(selected);
  // dieselbe Rangfolge wie MapView.fitMarked
  const target = marked
    ? {
        Icon: BoxDashed,
        label: `Auswahl einpassen (${marked} Hex)`,
        enabled: true,
      }
    : hasRoute
      ? { Icon: Route, label: 'Route einpassen', enabled: true }
      : island
        ? { Icon: TreePalm, label: 'Insel einpassen', enabled: true }
        : { Icon: TreePalm, label: 'Nichts markiert', enabled: false };
  const zoom = report && viewport ? Math.round(viewport.scale * 100) : null;

  return (
    <ButtonGroup>
      <Tooltip label="Zurück zur vorigen Ansicht" shortcut="R">
        <Button
          variant="outline"
          aria-label="Vorige Ansicht"
          aria-keyshortcuts="R"
          size="icon"
          disabled={!report || !view?.canGoBack}
          onClick={() => view?.back()}
        >
          <Undo2 size={16} aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip label="Ganze Ebene einpassen" shortcut="0">
        <Button
          variant="outline"
          aria-label="Karte einpassen"
          aria-keyshortcuts="0"
          size="icon"
          disabled={!view || !report}
          onClick={() => {
            if (!view) return;
            view.remember();
            view.fit();
            setViewport(view.viewport);
          }}
        >
          <Fullscreen size={16} aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip label={target.label} shortcut="M">
        <Button
          variant="outline"
          aria-label={target.label}
          aria-keyshortcuts="M"
          id="fitmarked"
          size="icon"
          disabled={!target.enabled}
          onClick={() => view?.fitMarked()}
        >
          <target.Icon size={16} aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip label="Auf 100 % zoomen" shortcut="1">
        <Button
          variant="outline"
          aria-label="Auf 100 % zoomen"
          aria-keyshortcuts="1"
          id="zoomlevel"
          className="w-16 tabular-nums"
          disabled={!view || !report}
          onClick={() => view?.flyToScale(1)}
        >
          {zoom === null ? '—' : `${zoom} %`}
        </Button>
      </Tooltip>
    </ButtonGroup>
  );
}
