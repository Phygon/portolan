import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  type Modifier,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  addGroup,
  MAX_RING,
  moveGroup,
  removeGroup,
  type TerritoryGroup,
  type TerritoryMode,
  type TerritoryState,
} from '../../render/territory.ts';
import { zoneColor } from '../../render/zones.ts';
import { saveTerritories } from '../../settings.ts';
import {
  mapViewAtom,
  overlayToolAtom,
  reportAtom,
  statusAtom,
  territoriesAtom,
  territoryGroupAtom,
} from '../../state.ts';
import { ColorStrip } from './ColorStrip.tsx';
import { Button, Tooltip } from './primitives.tsx';
import { ToolPanel } from './ToolPanel.tsx';

const MODES: readonly [TerritoryMode, string][] = [
  ['rim', 'Saum'],
  ['fill', 'Fläche'],
];
const RINGS = [...Array(MAX_RING + 1).keys()];

/** The list is narrow: a row only moves up and down. */
const restrictToList: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/** One row of the list; its colour swatch is the drag handle. */
function GroupRow({
  group,
  onShow,
  children,
}: {
  group: TerritoryGroup;
  onShow: () => void;
  children: (handle: ReactNode) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: group.id,
    attributes: { roleDescription: 'verschiebbar' },
  });
  return (
    <div
      ref={setNodeRef}
      className={`relative flex items-center gap-1.5 ${isDragging ? 'z-10 bg-panel' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {children(
        <Tooltip label="Ziehen: Reihenfolge ändern · Doppelklick: hinspringen">
          <button
            {...attributes}
            {...listeners}
            ref={setActivatorNodeRef}
            type="button"
            aria-label={`${group.name} verschieben`}
            onDoubleClick={onShow}
            className="size-3.5 flex-none cursor-grab touch-none rounded-sm border border-line active:cursor-grabbing"
            style={{ backgroundColor: zoneColor(group.color).hex }}
          />
        </Tooltip>,
      )}
    </div>
  );
}

/** Gebiete-Werkzeug: Gruppen, Meeresbreite und Darstellung (DESIGN.md §16). */
export function TerritoryPanel() {
  const overlayTool = useAtomValue(overlayToolAtom);
  const [state, setState] = useAtom(territoriesAtom);
  const [picked, setPicked] = useAtom(territoryGroupAtom);
  const report = useAtomValue(reportAtom);
  const view = useAtomValue(mapViewAtom);
  const setStatus = useSetAtom(statusAtom);
  const active = overlayTool === 'area';
  const current = state.groups.find((g) => g.id === picked) ?? state.groups[0];
  const change = (next: TerritoryState): void => {
    setState(next);
    saveTerritories(next, report?.summary.game ?? '', window.localStorage);
  };
  const sensors = useSensors(
    // a few pixels before it drags, so the double click gets through
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const nameOf = (id: string | number): string =>
    state.groups.find((g) => g.id === id)?.name ?? '';
  const dragEnd = ({ active, over }: DragEndEvent): void => {
    const to = state.groups.findIndex((g) => g.id === over?.id);
    if (to >= 0) change(moveGroup(state, String(active.id), to));
  };

  return (
    <ToolPanel id="areapanel" label="Gebiete-Werkzeug" active={active}>
      <span className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
        Gebiete
      </span>
      <div id="arealist" className="max-h-44 space-y-1 overflow-y-auto">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToList]}
          onDragEnd={dragEnd}
          accessibility={{
            screenReaderInstructions: {
              draggable:
                'Leertaste nimmt das Gebiet auf, Pfeiltasten verschieben es, Leertaste legt es ab, Esc bricht ab.',
            },
            announcements: {
              onDragStart: ({ active }) => `${nameOf(active.id)} aufgenommen`,
              onDragOver: ({ active, over }) =>
                over
                  ? `${nameOf(active.id)} an der Stelle von ${nameOf(over.id)}`
                  : undefined,
              onDragEnd: ({ active }) => `${nameOf(active.id)} abgelegt`,
              onDragCancel: ({ active }) =>
                `Verschieben von ${nameOf(active.id)} abgebrochen`,
            },
          }}
        >
          <SortableContext
            items={state.groups}
            strategy={verticalListSortingStrategy}
          >
            {state.groups.map((group) => (
              <GroupRow
                key={group.id}
                group={group}
                onShow={() => {
                  setPicked(group.id);
                  if (view && !view.flyToTerritory(group.id))
                    setStatus(`${group.name}: nichts auf dieser Ebene`);
                }}
              >
                {(handle) => (
                  <>
                    <input
                      type="radio"
                      name="areagroup"
                      aria-label={`${group.name} wählen`}
                      checked={group.id === current?.id}
                      onChange={() => setPicked(group.id)}
                    />
                    {handle}
                    <input
                      aria-label="Gebietsname"
                      className="h-7 min-w-0 flex-1 rounded-md border border-line bg-control px-2 text-sm text-text outline-none focus:border-accent"
                      maxLength={60}
                      value={group.name}
                      onFocus={() => setPicked(group.id)}
                      onChange={(event) =>
                        change({
                          ...state,
                          groups: state.groups.map((g) =>
                            g.id === group.id
                              ? { ...g, name: event.target.value }
                              : g,
                          ),
                        })
                      }
                    />
                    <Tooltip label="Gebiet löschen">
                      <button
                        type="button"
                        aria-label={`${group.name} löschen`}
                        className="cursor-pointer text-muted hover:text-text"
                        onClick={() => change(removeGroup(state, group.id))}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </Tooltip>
                  </>
                )}
              </GroupRow>
            ))}
          </SortableContext>
        </DndContext>
      </div>
      {current && (
        <ColorStrip
          id="areacolors"
          value={current.color}
          noun="Gebiet"
          onChange={(color) =>
            change({
              ...state,
              groups: state.groups.map((g) =>
                g.id === current.id ? { ...g, color } : g,
              ),
            })
          }
        />
      )}
      <Button
        id="area-add"
        size="small"
        onClick={() => {
          const id = `g${Date.now().toString(36)}`;
          change(addGroup(state, id));
          setPicked(id);
        }}
      >
        Neues Gebiet
      </Button>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <span className="w-10">Meer</span>
        {RINGS.map((ring) => (
          <Button
            key={ring}
            aria-label={`${ring} Felder Meer`}
            aria-pressed={state.ring === ring}
            size="chip"
            onClick={() => change({ ...state, ring })}
          >
            {ring}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <span className="w-10">Farbe</span>
        {MODES.map(([mode, label]) => (
          <Button
            key={mode}
            aria-pressed={state.mode === mode}
            size="chip"
            onClick={() => change({ ...state, mode })}
          >
            {label}
          </Button>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-muted text-pretty">
        Klick auf Insel: zuordnen · auf Meer: malen oder wegnehmen · Farbfeld
        ziehen: Reihenfolge, Doppelklick: hinspringen · Esc oder Rechtsklick:
        beenden
      </p>
    </ToolPanel>
  );
}
