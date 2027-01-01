import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect, useRef } from 'react';

import { browserStore, snapshotId } from '../../persistence.ts';
import type { MapView } from '../../render/map-view.ts';
import {
  readPins,
  readTerritories,
  readUserZones,
  savePins,
  saveTerritories,
  saveUserZones,
  TERRITORY_SAVE_FAILED,
} from '../../settings.ts';
import {
  overlayToolAtom,
  pinColorAtom,
  reportAtom,
  selectedPinAtom,
  selectedZoneAtom,
  statusAtom,
  territoriesAtom,
  territoryGroupAtom,
  userPinsAtom,
  userZonesAtom,
  zoneColorAtom,
} from '../../state.ts';

/** Zonen, Pins und Gebiete: Werkzeug und Tasten an den Renderer binden,
 * je Bericht bzw. Spiel laden und Änderungen speichern. */
export function useOverlays(
  view: MapView | null,
  onStatus?: (text: string) => void,
): void {
  const report = useAtomValue(reportAtom);
  const [overlayTool, setOverlayTool] = useAtom(overlayToolAtom);
  const [territories, setTerritories] = useAtom(territoriesAtom);
  const [territoryGroup, setTerritoryGroup] = useAtom(territoryGroupAtom);
  const setUserZones = useSetAtom(userZonesAtom);
  const setUserPins = useSetAtom(userPinsAtom);
  const setSelectedZone = useSetAtom(selectedZoneAtom);
  const setSelectedPin = useSetAtom(selectedPinAtom);
  const setZoneColor = useSetAtom(zoneColorAtom);
  const setPinColor = useSetAtom(pinColorAtom);
  const setStatus = useSetAtom(statusAtom);
  const gameRef = useRef('');
  const reportIdRef = useRef<string | null>(null);

  // Muss vor den Effekten stehen, die Daten in den Renderer schreiben.
  useEffect(() => {
    if (!view) return;
    view.onToolExit = () => setOverlayTool('none');
    view.onZonesChange = (zones) => {
      setUserZones(zones.map((zone) => ({ ...zone })));
      setSelectedZone((current) => {
        if (!current) return null;
        const updated = zones.find((zone) => zone.id === current.id);
        return updated ? { ...updated } : null;
      });
      if (reportIdRef.current) {
        saveUserZones(zones, reportIdRef.current, browserStore());
      }
    };
    view.onZoneSelect = (zone) => {
      if (view.overlayTool !== 'zone') return;
      setSelectedZone(zone ? { ...zone } : null);
      if (zone) setZoneColor(zone.color);
    };
    view.onTerritoriesChange = (state, group) => {
      setTerritories(state);
      setTerritoryGroup(group);
      if (!saveTerritories(state, gameRef.current, browserStore()))
        setStatus(TERRITORY_SAVE_FAILED);
    };
    view.onPinsChange = (pins) => {
      setUserPins(pins.map((pin) => ({ ...pin })));
      setSelectedPin((current) => {
        if (!current) return null;
        const updated = pins.find((pin) => pin.id === current.id);
        return updated ? { ...updated } : null;
      });
      if (reportIdRef.current) {
        savePins(pins, reportIdRef.current, browserStore());
      }
    };
    view.onPinSelect = (pin) => {
      if (view.overlayTool !== 'pin') return;
      setSelectedPin(pin ? { ...pin } : null);
      if (pin) setPinColor(pin.color);
    };
    return () => {
      view.onToolExit = null;
      view.onZonesChange = null;
      view.onZoneSelect = null;
      view.onPinsChange = null;
      view.onTerritoriesChange = null;
      view.onPinSelect = null;
      reportIdRef.current = null;
      setUserZones([]);
      setUserPins([]);
      setSelectedZone(null);
      setSelectedPin(null);
    };
  }, [
    view,
    setOverlayTool,
    setUserZones,
    setUserPins,
    setSelectedZone,
    setSelectedPin,
    setZoneColor,
    setPinColor,
    setTerritories,
    setTerritoryGroup,
    setStatus,
  ]);

  useEffect(() => {
    if (!view) return;
    view.setOverlayTool(overlayTool);
    if (overlayTool !== 'zone') setSelectedZone(null);
    if (overlayTool !== 'pin') setSelectedPin(null);
  }, [overlayTool, setSelectedPin, setSelectedZone, view]);

  useEffect(() => {
    if (!view) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const tool = view.overlayTool;
      if (tool === 'none') return;
      const target = event.target;
      const inField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;
      const captionId =
        tool === 'zone' ? 'zonelabel' : tool === 'pin' ? 'pinlabel' : null;
      const deleteEmptyCaption =
        (event.key === 'Delete' || event.key === 'Backspace') &&
        target instanceof HTMLInputElement &&
        target.id === captionId &&
        target.value === '';
      if (inField) {
        if (event.key === 'Escape' && target instanceof HTMLInputElement)
          target.blur();
        if (!deleteEmptyCaption) return;
        event.preventDefault();
      }
      // already handled: Esc cancels a drag in a tool panel
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setOverlayTool('none');
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (tool === 'zone' && view.deleteSelectedZone()) {
          setStatus('Zone gelöscht');
          onStatus?.('Zone gelöscht');
        }
        if (tool === 'pin' && view.deleteSelectedPin()) {
          setStatus('Pin gelöscht');
          onStatus?.('Pin gelöscht');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOverlayTool, setStatus, view, onStatus]);

  const game = report?.summary.game ?? '';
  useEffect(() => {
    gameRef.current = game;
    setTerritories(readTerritories(game, browserStore()));
    setTerritoryGroup(null);
  }, [game, setTerritories, setTerritoryGroup]);

  useEffect(() => {
    view?.setTerritories(territories, territoryGroup);
  }, [territories, territoryGroup, view]);

  useEffect(() => {
    if (!view) return;
    const id = report ? snapshotId(report) : null;
    reportIdRef.current = id;
    const zones = id ? readUserZones(id, browserStore()) : [];
    const pins = id ? readPins(id, browserStore()) : [];
    view.setUserZones(zones);
    view.setPins(pins);
    setUserZones(zones);
    setUserPins(pins);
    setSelectedZone(null);
    setSelectedPin(null);
  }, [
    report,
    setSelectedPin,
    setSelectedZone,
    setUserPins,
    setUserZones,
    view,
  ]);
}
