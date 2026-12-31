import { useAtomValue, useSetAtom } from 'jotai';
import { PictureInPicture2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Minimap } from '../../render/minimap.ts';
import {
  mapSettingsAtom,
  mapViewAtom,
  planeAtom,
  reportAtom,
  statusAtom,
  viewportAtom,
} from '../../state.ts';
import { Button, Tooltip } from './primitives.tsx';

import { SidebarFold } from './SidebarFold.tsx';

/** Overview canvas with the same imperative Minimap as the legacy sidebar. */
export function MinimapPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<Minimap | null>(null);
  const popoutMinimapRef = useRef<Minimap | null>(null);
  const popoutWindowRef = useRef<Window | null>(null);
  const popoutBusyRef = useRef(false);
  const [popoutOpen, setPopoutOpen] = useState(false);
  const [popoutBusy, setPopoutBusy] = useState(false);
  const view = useAtomValue(mapViewAtom);
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const viewport = useAtomValue(viewportAtom);
  const settings = useAtomValue(mapSettingsAtom);
  const setStatus = useSetAtom(statusAtom);
  const canDetach =
    typeof window.documentPictureInPicture?.requestWindow === 'function';

  const closePopout = useCallback(() => {
    const win = popoutWindowRef.current;
    popoutWindowRef.current = null;
    if (win && !win.closed) win.close();
    popoutMinimapRef.current?.dispose();
    popoutMinimapRef.current = null;
    popoutBusyRef.current = false;
    setPopoutBusy(false);
    setPopoutOpen(false);
  }, []);

  const openPopout = useCallback(async () => {
    const pip = window.documentPictureInPicture;
    if (!pip || !view || popoutWindowRef.current || popoutBusyRef.current)
      return;
    popoutBusyRef.current = true;
    setPopoutBusy(true);
    let win: Window;
    try {
      win = await pip.requestWindow({ width: 360, height: 320 });
    } catch (error) {
      popoutBusyRef.current = false;
      setPopoutBusy(false);
      setStatus(
        `Popout fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    let nextMinimap: Minimap | null = null;
    try {
      // A fresh canvas is required: adopting the live sidebar canvas can close
      // the Document PiP window in current Chromium versions.
      for (const node of document.querySelectorAll(
        'style, link[rel="stylesheet"]',
      ))
        win.document.head.appendChild(node.cloneNode(true));
      win.document.title = 'portolan · Übersicht';
      win.document.body.style.cssText =
        'margin: 0; overflow: hidden; background: #000;';
      const pipCanvas = win.document.createElement('canvas');
      pipCanvas.id = 'minimappip';
      pipCanvas.setAttribute(
        'aria-label',
        'Übersichtskarte im schwebenden Fenster',
      );
      pipCanvas.style.cssText =
        'display: block; cursor: pointer; touch-action: none;';
      const fitPipCanvas = () => {
        // PiP does not resolve percentage heights consistently; use its px size.
        pipCanvas.style.width = `${win.innerWidth}px`;
        pipCanvas.style.height = `${win.innerHeight}px`;
      };
      fitPipCanvas();
      win.document.body.appendChild(pipCanvas);
      nextMinimap = new Minimap(pipCanvas, view, { fill: true });
      popoutWindowRef.current = win;
      popoutMinimapRef.current = nextMinimap;
      win.addEventListener('resize', () => {
        fitPipCanvas();
        nextMinimap?.refresh();
      });
      win.addEventListener('pagehide', closePopout);
      setPopoutOpen(true);
      nextMinimap.refresh();
    } catch (error) {
      nextMinimap?.dispose();
      popoutMinimapRef.current = null;
      popoutWindowRef.current = null;
      if (!win.closed) win.close();
      setStatus(
        `Popout fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      popoutBusyRef.current = false;
      setPopoutBusy(false);
    }
  }, [closePopout, setStatus, view]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view) return;
    const minimap = new Minimap(canvas, view);
    minimapRef.current = minimap;
    minimap.refresh();
    return () => {
      minimap.dispose();
      minimapRef.current = null;
      closePopout();
    };
  }, [view, closePopout]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Die Atome sind die Refresh-Trigger für das imperative Canvas.
  useEffect(() => {
    minimapRef.current?.refresh();
    popoutMinimapRef.current?.refresh();
  }, [report, plane, viewport, settings, popoutOpen, view]);

  return (
    <SidebarFold
      id="minimapbox"
      title="Übersicht"
      setting="minimapOpen"
      action={
        <Tooltip label="Als schwebendes Fenster öffnen (Document Picture-in-Picture)">
          <Button
            variant="outline"
            size="icon-xs"
            id="minimappop"
            type="button"
            className="size-6 text-muted"
            aria-label="Minimap ausklappern"
            hidden={!canDetach || popoutOpen}
            disabled={!view || popoutBusy}
            onClick={() => void openPopout()}
          >
            <PictureInPicture2 size={13} aria-hidden="true" />
          </Button>
        </Tooltip>
      }
    >
      <Tooltip label="Klick oder Drag zentriert die Hauptkarte" side="left">
        <canvas
          ref={canvasRef}
          id="minimap"
          aria-label="Übersichtskarte"
          className="mt-1.5 block w-full cursor-pointer rounded border border-line"
          style={{ touchAction: 'none' }}
          hidden={popoutOpen}
        />
      </Tooltip>
      <div
        id="minimappipped"
        className="mt-1.5 text-[11px] text-muted"
        hidden={!popoutOpen}
      >
        Die Minimap ist im schwebenden Fenster geöffnet — das Fenster schließen
        holt sie zurück.
      </div>
    </SidebarFold>
  );
}
