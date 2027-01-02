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
  addJointGroup,
  groupColors,
  MAX_PARTNERS,
  MAX_RING,
  moveGroup,
  removeGroup,
  type TerritoryGroup,
  type TerritoryMode,
  type TerritoryState,
} from '../../render/territory.ts';
import type { ZoneColorId } from '../../render/zones.ts';
import { saveTerritories, TERRITORY_SAVE_FAILED } from '../../settings.ts';
import {
  mapViewAtom,
  overlayToolAtom,
  reportAtom,
  statusAtom,
  territoriesAtom,
  territoryGroupAtom,
} from '../../state.ts';
import { ColorStrip } from './ColorStrip.tsx';
import {
  Button,
  Input,
  PanelTitle,
  RadioGroup,
  RadioGroupItem,
  ToggleGroup,
  Tooltip,
} from './primitives.tsx';
import { swatchBackground } from './swatch.ts';
import { ToolPanel } from './ToolPanel.tsx';

const MODES: readonly { value: TerritoryMode; label: string }[] = [
  { value: 'rim', label: 'Saum' },
  { value: 'fill', label: 'Fläche' },
];
const RINGS = [...Array(MAX_RING + 1).keys()].map((ring) => ({
  value: ring,
  label: String(ring),
  ariaLabel: `${ring} Felder Meer`,
}));

/** The list is narrow: a row only moves up and down. */
const restrictToList: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/** One row of the list; its colour swatch is the drag handle. */
function GroupRow({
  group,
  colors,
  onShow,
  children,
}: {
  group: TerritoryGroup;
  colors: ZoneColorId[];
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
            style={{ background: swatchBackground(colors) }}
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
  // nur einfache Gebiete können Partner sein
  const plain = state.groups.filter((g) => !g.partners);
  const newId = (): string => `g${Date.now().toString(36)}`;
  const change = (next: TerritoryState): void => {
    setState(next);
    const game = report?.summary.game ?? '';
    if (!saveTerritories(next, game, window.localStorage))
      setStatus(TERRITORY_SAVE_FAILED);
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
      <PanelTitle>Gebiete</PanelTitle>
      <RadioGroup
        id="arealist"
        aria-label="Gewähltes Gebiet"
        className="-m-1 max-h-[max(11rem,calc(100dvh-30rem))] space-y-1 overflow-y-auto p-1"
        value={current?.id ?? ''}
        onValueChange={(id) => setPicked(id as string)}
        onKeyDown={(event) => {
          // Pfeile wandern nur zwischen den Radios: Namensfeld und
          // Ziehgriff stehen auch in der Gruppe und brauchen sie selbst
          const target = event.target as HTMLElement;
          if (target.getAttribute('role') !== 'radio')
            event.preventBaseUIHandler();
        }}
      >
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
                colors={groupColors(group, state.groups)}
                onShow={() => {
                  setPicked(group.id);
                  if (view && !view.flyToTerritory(group.id))
                    setStatus(`${group.name}: nichts auf dieser Ebene`);
                }}
              >
                {(handle) => (
                  <>
                    <RadioGroupItem
                      value={group.id}
                      aria-label={`${group.name} wählen`}
                    />
                    {handle}
                    <Input
                      aria-label="Gebietsname"
                      className="flex-1"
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
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`${group.name} löschen`}
                        onClick={() => change(removeGroup(state, group.id))}
                      >
                        <X size={14} aria-hidden="true" />
                      </Button>
                    </Tooltip>
                  </>
                )}
              </GroupRow>
            ))}
          </SortableContext>
        </DndContext>
      </RadioGroup>
      {current?.partners && (
        <fieldset id="areapartners" className="flex flex-wrap gap-1">
          <legend className="mb-1 text-xs text-muted">
            Gemeinsam verwaltet von (2–{MAX_PARTNERS})
          </legend>
          {plain.map((group) => {
            const partners = current.partners ?? [];
            const on = partners.includes(group.id);
            return (
              <Button
                key={group.id}
                variant="outline"
                size="sm"
                aria-pressed={on}
                className="aria-pressed:disabled:opacity-100"
                disabled={partners.length === (on ? 2 : MAX_PARTNERS)}
                onClick={() =>
                  change({
                    ...state,
                    groups: state.groups.map((g) =>
                      g.id === current.id
                        ? {
                            ...g,
                            partners: on
                              ? partners.filter((p) => p !== group.id)
                              : [...partners, group.id],
                          }
                        : g,
                    ),
                  })
                }
              >
                <span
                  aria-hidden="true"
                  className="size-3 flex-none rounded-sm"
                  style={{ background: swatchBackground([group.color]) }}
                />
                {group.name}
              </Button>
            );
          })}
        </fieldset>
      )}
      {current && !current.partners && (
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
        variant="outline"
        id="area-add"
        size="sm"
        onClick={() => {
          const id = newId();
          change(addGroup(state, id));
          setPicked(id);
        }}
      >
        Neues Gebiet
      </Button>
      <Button
        variant="outline"
        id="area-add-joint"
        size="sm"
        disabled={plain.length < 2}
        onClick={() => {
          const id = newId();
          // das gewählte Gebiet und das nächste; ändern lässt es sich darunter
          const first = plain.find((g) => g.id === current?.id) ?? plain[0]!;
          const second = plain.find((g) => g !== first)!;
          const pair = plain.filter((g) => g === first || g === second);
          change(
            addJointGroup(
              state,
              id,
              pair.map((g) => g.id),
            ),
          );
          setPicked(id);
        }}
      >
        Gemeinsames Gebiet
      </Button>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <span className="w-10">Meer</span>
        <ToggleGroup
          label="Meer"
          value={state.ring}
          options={RINGS}
          onValueChange={(ring) => change({ ...state, ring })}
        />
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <span className="w-10">Farbe</span>
        <ToggleGroup
          label="Farbe"
          value={state.mode}
          options={MODES}
          onValueChange={(mode) => change({ ...state, mode })}
        />
      </div>
      <p className="text-[11px] leading-snug text-muted text-pretty">
        Klick auf Insel: zuordnen · auf Meer: malen oder wegnehmen ·
        Shift+Ziehen: umranden · Farbfeld ziehen: Reihenfolge, Doppelklick:
        hinspringen · Esc oder Rechtsklick: beenden
      </p>
    </ToolPanel>
  );
}
