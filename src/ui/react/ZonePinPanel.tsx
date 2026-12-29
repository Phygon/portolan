import { useAtomValue, useSetAtom } from 'jotai';
import { Eye, EyeOff, X } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { cellCenter } from '../../render/hex.ts';
import {
  ZONE_COLORS,
  type ZoneColorId,
  zoneCenter,
  zoneColor,
} from '../../render/zones.ts';
import {
  mapViewAtom,
  overlayToolAtom,
  pinColorAtom,
  planeAtom,
  selectedPinAtom,
  selectedZoneAtom,
  userPinsAtom,
  userZonesAtom,
  zoneColorAtom,
} from '../../state.ts';

const panelClass =
  'absolute right-3 top-3 z-30 grid w-60 gap-2 rounded-md border border-line bg-panel p-2.5 shadow-[0_8px_20px_rgb(0_0_0/0.45)]';

function ColorStrip({
  id,
  value,
  noun,
  onChange,
}: {
  id: string;
  value: ZoneColorId;
  noun: 'Zone' | 'Pin';
  onChange: (color: ZoneColorId) => void;
}) {
  return (
    <div id={id} className="flex flex-wrap gap-1.5">
      {ZONE_COLORS.map((color) => (
        <button
          key={color.id}
          type="button"
          title={`${noun}: ${color.label}`}
          aria-label={`${noun}Farbe ${color.label}`}
          aria-pressed={value === color.id}
          className={`size-5 flex-none cursor-pointer rounded-full border border-line ${
            value === color.id ? 'ring-2 ring-white/80' : ''
          }`}
          style={{ backgroundColor: color.hex }}
          onClick={() => onChange(color.id)}
        />
      ))}
    </div>
  );
}

function countText(
  current: number,
  total: number,
  singular: string,
  plural: string,
): string {
  if (total === 0) return '';
  if (current === total)
    return total === 1 ? `1 ${singular}` : `${total} ${plural}`;
  return `${current} von ${total} ${plural}`;
}

/** Zonen-Werkzeug und die pro Ebene ge-filterte Zonenliste (DESIGN.md §11). */
export function ZonePanel() {
  const view = useAtomValue(mapViewAtom);
  const zones = useAtomValue(userZonesAtom);
  const selected = useAtomValue(selectedZoneAtom);
  const plane = useAtomValue(planeAtom);
  const color = useAtomValue(zoneColorAtom);
  const active = useAtomValue(overlayToolAtom) === 'zone';
  const setOverlayTool = useSetAtom(overlayToolAtom);
  const setZoneColor = useSetAtom(zoneColorAtom);
  const labelRef = useRef<HTMLInputElement>(null);
  const current = zones.filter((zone) => zone.plane === plane);

  useEffect(() => {
    if (active && selected) labelRef.current?.focus();
  }, [active, selected]);

  return (
    <section
      id="zonepanel"
      aria-label="Zonen-Werkzeug"
      hidden={!active}
      className={active ? panelClass : 'hidden'}
      onContextMenu={(event) => {
        if (!active || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        setOverlayTool('none');
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
          Zonen
        </span>
        <span
          id="zonecount"
          aria-live="polite"
          className="min-h-[1.5em] text-[11px] leading-[1.5] text-muted tabular-nums"
        >
          {countText(current.length, zones.length, 'Zone', 'Zonen')}
        </span>
      </div>
      <ColorStrip
        id="zonecolors"
        value={selected?.color ?? color}
        noun="Zone"
        onChange={(next) => {
          setZoneColor(next);
          view?.setZoneColor(next);
        }}
      />
      <input
        ref={labelRef}
        id="zonelabel"
        aria-label="Zonenbeschriftung"
        className="h-8 w-full rounded-md border border-line bg-control px-2 text-sm text-text outline-none focus:border-accent"
        placeholder="Beschriftung"
        maxLength={60}
        value={selected?.label ?? ''}
        onChange={(event) => {
          if (selected) view?.setZoneLabel(selected.id, event.target.value);
        }}
      />
      <div id="zonelist" className="max-h-44 space-y-1 overflow-y-auto">
        {current.map((zone, index) => {
          const colorInfo = zoneColor(zone.color);
          const shape =
            zone.shape.kind === 'disk'
              ? `Radius ${zone.shape.radius}`
              : `${zone.shape.cells.length} Hex`;
          const label =
            zone.label === ''
              ? `Zone ${index + 1} · ${colorInfo.label} · ${shape}`
              : zone.label;
          return (
            <div
              key={zone.id}
              data-zone-id={zone.id}
              className={`flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-control ${
                selected?.id === zone.id ? 'bg-control' : ''
              }`}
            >
              <button
                type="button"
                title={zone.hidden ? 'Zone zeigen' : 'Zone verstecken'}
                aria-label={zone.hidden ? 'Zone zeigen' : 'Zone verstecken'}
                className="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border"
                style={{
                  borderColor: colorInfo.hex,
                  backgroundColor: zone.hidden ? 'transparent' : colorInfo.hex,
                }}
                onClick={() => view?.setZoneHidden(zone.id, !zone.hidden)}
              >
                {zone.hidden ? (
                  <EyeOff size={10} aria-hidden="true" />
                ) : (
                  <Eye size={10} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                title="Klick zentriert die Karte auf die Zone"
                className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs tabular-nums"
                onClick={() => {
                  if (!view) return;
                  view.selectZone(zone.id);
                  const center = zoneCenter(zone);
                  const { px, py } = cellCenter(center.x, center.y);
                  view.centerOn(px, py);
                }}
              >
                {label}
              </button>
              <button
                type="button"
                title="Zone löschen"
                aria-label={`Zone ${index + 1} löschen`}
                className="flex-none cursor-pointer rounded p-1 text-muted hover:text-text"
                onClick={() => view?.deleteZone(zone.id)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] leading-snug text-muted text-pretty">
        Drag: Zone zeichnen · Klick: wählen · ENTF: löschen
      </p>
    </section>
  );
}

/** Pin-Werkzeug und die pro Ebene ge-filterte Pin-Liste (DESIGN.md §12). */
export function PinPanel() {
  const view = useAtomValue(mapViewAtom);
  const pins = useAtomValue(userPinsAtom);
  const selected = useAtomValue(selectedPinAtom);
  const plane = useAtomValue(planeAtom);
  const color = useAtomValue(pinColorAtom);
  const active = useAtomValue(overlayToolAtom) === 'pin';
  const setOverlayTool = useSetAtom(overlayToolAtom);
  const setPinColor = useSetAtom(pinColorAtom);
  const labelRef = useRef<HTMLInputElement>(null);
  const current = pins.filter((pin) => pin.plane === plane);

  useEffect(() => {
    if (active && selected) labelRef.current?.focus();
  }, [active, selected]);

  return (
    <section
      id="pinpanel"
      aria-label="Pin-Werkzeug"
      hidden={!active}
      className={active ? panelClass : 'hidden'}
      onContextMenu={(event) => {
        if (!active || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        setOverlayTool('none');
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
          Pins
        </span>
        <span
          id="pincount"
          aria-live="polite"
          className="min-h-[1.5em] text-[11px] leading-[1.5] text-muted tabular-nums"
        >
          {countText(current.length, pins.length, 'Pin', 'Pins')}
        </span>
      </div>
      <ColorStrip
        id="pincolors"
        value={selected?.color ?? color}
        noun="Pin"
        onChange={(next) => {
          setPinColor(next);
          view?.setPinColor(next);
        }}
      />
      <input
        ref={labelRef}
        id="pinlabel"
        aria-label="Pinbeschriftung"
        className="h-8 w-full rounded-md border border-line bg-control px-2 text-sm text-text outline-none focus:border-accent"
        placeholder="Beschriftung"
        maxLength={60}
        value={selected?.label ?? ''}
        onChange={(event) => {
          if (selected) view?.setPinLabel(selected.id, event.target.value);
        }}
      />
      <div id="pinlist" className="max-h-44 space-y-1 overflow-y-auto">
        {current.map((pin, index) => {
          const colorInfo = zoneColor(pin.color);
          const label =
            pin.label === ''
              ? `Pin ${index + 1} · ${colorInfo.label}`
              : pin.label;
          return (
            <div
              key={pin.id}
              data-pin-id={pin.id}
              className={`flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-control ${
                selected?.id === pin.id ? 'bg-control' : ''
              }`}
            >
              <button
                type="button"
                title={pin.hidden ? 'Pin zeigen' : 'Pin verstecken'}
                aria-label={pin.hidden ? 'Pin zeigen' : 'Pin verstecken'}
                className="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border"
                style={{
                  borderColor: colorInfo.hex,
                  backgroundColor: pin.hidden ? 'transparent' : colorInfo.hex,
                }}
                onClick={() => view?.setPinHidden(pin.id, !pin.hidden)}
              >
                {pin.hidden ? (
                  <EyeOff size={10} aria-hidden="true" />
                ) : (
                  <Eye size={10} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                title="Klick zentriert die Karte auf den Pin"
                className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs tabular-nums"
                onClick={() => {
                  if (!view) return;
                  view.selectPin(pin.id);
                  const { px, py } = cellCenter(pin.x, pin.y);
                  view.centerOn(px, py);
                }}
              >
                {label}
              </button>
              <button
                type="button"
                title="Pin löschen"
                aria-label={`Pin ${index + 1} löschen`}
                className="flex-none cursor-pointer rounded p-1 text-muted hover:text-text"
                onClick={() => view?.deletePin(pin.id)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] leading-snug text-muted text-pretty">
        Klick: Pin setzen · Drag: verschieben · ENTF: löschen
      </p>
    </section>
  );
}
