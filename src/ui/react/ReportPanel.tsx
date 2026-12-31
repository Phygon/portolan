import { Select as BaseSelect } from '@base-ui/react/select';
import { useAtomValue, useSetAtom } from 'jotai';
import { Check, ChevronsUpDown } from 'lucide-react';
import {
  planeAtom,
  reportAtom,
  selectedRegionAtom,
  storageNoteAtom,
  viewportAtom,
} from '../../state.ts';
import { DetailRow } from './DetailRow.tsx';
import { SidebarFold } from './SidebarFold.tsx';

/** Bericht und Ebenenauswahl als erster, persistenter Sidebar-Fold. */
export function ReportPanel() {
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const viewport = useAtomValue(viewportAtom);
  const storageNote = useAtomValue(storageNoteAtom);
  const setPlane = useSetAtom(planeAtom);
  const setSelected = useSetAtom(selectedRegionAtom);

  return (
    <SidebarFold id="reportbox" title="Bericht" setting="reportOpen">
      {report ? (
        <div className="text-sm">
          <dl
            id="report-detail"
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-sm"
          >
            <DetailRow label="Name" value={report.name} title={report.name} />
            <DetailRow
              label="Regionen"
              value={String(report.summary.regions.length)}
            />
            <DetailRow
              label="Ebenen"
              value={String(report.summary.planes.length)}
            />
            {report.summary.game && (
              <DetailRow label="Spiel" value={report.summary.game} />
            )}
            {report.summary.turn !== undefined && (
              <DetailRow label="Runde" value={String(report.summary.turn)} />
            )}
            <DetailRow
              label="Zoom"
              value={viewport ? `${Math.round(viewport.scale * 100)} %` : '—'}
            />
          </dl>
          {storageNote && (
            <p className="mt-2 text-xs text-red-400">{storageNote}</p>
          )}
          <div className="mt-2 flex flex-col gap-1">
            <BaseSelect.Root
              items={report.summary.planes.map((number) => ({
                label: `Ebene ${number}`,
                value: number,
              }))}
              value={plane}
              onValueChange={(next) => {
                if (next === null) return;
                setPlane(next);
                setSelected(null);
              }}
              modal={false}
            >
              <BaseSelect.Label className="cursor-default text-sm text-muted">
                Ebene
              </BaseSelect.Label>
              <BaseSelect.Trigger
                id="plane-select"
                className="flex h-8 w-full items-center justify-between gap-2 rounded-md border border-line bg-control px-2 text-left text-text outline-none hover:bg-line focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2"
              >
                <BaseSelect.Value />
                <BaseSelect.Icon className="text-muted">
                  <ChevronsUpDown size={14} aria-hidden="true" />
                </BaseSelect.Icon>
              </BaseSelect.Trigger>
              <BaseSelect.Portal>
                <BaseSelect.Positioner
                  className="z-50 outline-none"
                  align="start"
                  sideOffset={4}
                  alignItemWithTrigger={false}
                >
                  <BaseSelect.Popup className="min-w-[var(--anchor-width)] rounded-md border border-line bg-panel p-1 text-text shadow-xl outline-none">
                    <BaseSelect.List className="max-h-[var(--available-height)] overflow-y-auto">
                      {report.summary.planes.map((number) => (
                        <BaseSelect.Item
                          key={number}
                          value={number}
                          className="grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-control"
                        >
                          <BaseSelect.ItemIndicator className="col-start-1 text-accent">
                            <Check size={12} aria-hidden="true" />
                          </BaseSelect.ItemIndicator>
                          <BaseSelect.ItemText className="col-start-2">
                            Ebene {number}
                          </BaseSelect.ItemText>
                        </BaseSelect.Item>
                      ))}
                    </BaseSelect.List>
                  </BaseSelect.Popup>
                </BaseSelect.Positioner>
              </BaseSelect.Portal>
            </BaseSelect.Root>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">Keine Karte geladen.</p>
      )}
    </SidebarFold>
  );
}
