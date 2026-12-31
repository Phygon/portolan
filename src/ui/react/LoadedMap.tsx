import { useAtomValue, useSetAtom } from 'jotai';

import {
  planeAtom,
  reportAtom,
  selectedRegionAtom,
  viewportAtom,
} from '../../state.ts';
import { DetailRow } from './DetailRow.tsx';
import { Select } from './primitives.tsx';

/** Die geladene Karte und ihre Ebene, rechts in der Kopfzeile. */
export function LoadedMap() {
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const viewport = useAtomValue(viewportAtom);
  const setPlane = useSetAtom(planeAtom);
  const setSelected = useSetAtom(selectedRegionAtom);
  if (!report) return null;
  const { game, turn, regions, planes } = report.summary;

  return (
    <>
      <div className="group relative min-w-0">
        <button
          type="button"
          id="loadedmap"
          className="max-w-64 cursor-default truncate text-sm focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-3"
          aria-describedby="report-detail"
        >
          {report.name.replace(/\.cr$/i, '')}
          {turn !== undefined && (
            <span className="text-muted"> · Runde {turn}</span>
          )}
        </button>
        <dl
          id="report-detail"
          className="absolute right-0 top-full z-50 hidden w-60 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-md border border-line bg-panel p-3 text-sm shadow-xl group-focus-within:grid group-hover:grid"
        >
          <DetailRow label="Name" value={report.name} title={report.name} />
          <DetailRow label="Regionen" value={String(regions.length)} />
          <DetailRow label="Ebenen" value={String(planes.length)} />
          {game && <DetailRow label="Spiel" value={game} />}
          {turn !== undefined && (
            <DetailRow label="Runde" value={String(turn)} />
          )}
          <DetailRow
            label="Zoom"
            value={viewport ? `${Math.round(viewport.scale * 100)} %` : '—'}
          />
        </dl>
      </div>
      <div className="w-28 flex-none">
        <Select
          id="plane-select"
          label="Ebene"
          hideLabel
          value={String(plane)}
          options={planes.map((number) => ({
            value: String(number),
            label: `Ebene ${number}`,
          }))}
          onValueChange={(next) => {
            setPlane(Number(next));
            setSelected(null);
          }}
        />
      </div>
    </>
  );
}
