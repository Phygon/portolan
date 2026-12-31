import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  BoxDashed,
  CircleDashed,
  FileDown,
  Flag,
  FolderOpen,
  Fullscreen,
  Image as ImageIcon,
  Map as MapIcon,
  MapPin,
  NotebookPen,
  NotebookText,
  PanelRightClose,
  PanelRightOpen,
  TreePalm,
  X,
} from 'lucide-react';
import { type RefObject, useCallback, useRef } from 'react';

import {
  buildReportExport,
  exportFilename,
  patchesForRenames,
  saveBlob,
} from '../../export/export.ts';
import { snapshotId } from '../../persistence.ts';
import type { MapView } from '../../render/map-view.ts';
import {
  exportingAtom,
  exportProgressAtom,
  islandRenamesAtom,
  loadingAtom,
  notesDialogAtom,
  overlayToolAtom,
  pngDialogOpenAtom,
  reportAtom,
  statusAtom,
  viewportAtom,
  viewSettingsAtom,
} from '../../state.ts';
import { BrandCard } from './BrandCard.tsx';
import { ChangelogDialog } from './ChangelogDialog.tsx';
import { errorMessage, megabytes } from './format.ts';
import { MapLibrary } from './MapLibrary.tsx';
import {
  Button,
  Menu,
  Menubar,
  MenuItem,
  MenuSeparator,
  Tooltip,
} from './primitives.tsx';
import type { Reports } from './useReports.ts';
import { ViewMenu } from './ViewMenu.tsx';

const TOOLS = [
  {
    tool: 'select',
    id: 'selecttool',
    label: 'Auswahl-Werkzeug',
    Icon: BoxDashed,
  },
  { tool: 'zone', id: 'zonetool', label: 'Zonen-Werkzeug', Icon: CircleDashed },
  { tool: 'pin', id: 'pintool', label: 'Pin-Werkzeug', Icon: MapPin },
  { tool: 'area', id: 'areatool', label: 'Gebiete-Werkzeug', Icon: Flag },
  { tool: 'island', id: 'islandtool', label: 'Insel-Werkzeug', Icon: TreePalm },
] as const;

interface TopBarProps {
  reports: Reports;
  viewRef: RefObject<MapView | null>;
}

export function TopBar({ reports, viewRef }: TopBarProps) {
  const report = useAtomValue(reportAtom);
  const loading = useAtomValue(loadingAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const [settings, setSettings] = useAtom(viewSettingsAtom);
  const [overlayTool, setOverlayTool] = useAtom(overlayToolAtom);
  const [exporting, setExporting] = useAtom(exportingAtom);
  const setStatus = useSetAtom(statusAtom);
  const setViewport = useSetAtom(viewportAtom);
  const setPngOpen = useSetAtom(pngDialogOpenAtom);
  const setNotesDialog = useSetAtom(notesDialogAtom);
  const setExportProgress = useSetAtom(exportProgressAtom);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function toggleTool(tool: (typeof TOOLS)[number]['tool']): void {
    if (tool === 'area' && overlayTool !== 'area') {
      setSettings((current) => ({ ...current, territories: true }));
    }
    setOverlayTool(overlayTool === tool ? 'none' : tool);
  }

  const exportCr = useCallback(async () => {
    if (!report || exporting) return;
    setExporting(true);
    setExportProgress(null);
    setStatus('schreibe .cr …');
    try {
      // Let the status and exporting overlay paint before the synchronous encoder.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const patches = patchesForRenames(report.summary.regions, renames);
      const out = buildReportExport(
        report.bytes,
        patches,
        exportFilename(report.name, 'portolan', 'cr'),
      );
      saveBlob(out.blob, out.filename);
      const notes = [megabytes(out.blob.size), out.charset];
      if (patches.length) {
        notes.push(`${out.written} Regionen mit neuem Inselnamen`);
      }
      if (out.skipped) {
        notes.push(
          `${out.skipped} Umbenennungen ohne Region in diesem Bericht`,
        );
      }
      if (out.replaced) {
        notes.push(`${out.replaced} Zeichen passen nicht in ${out.charset}`);
      }
      setStatus(`.cr gespeichert: ${out.filename} · ${notes.join(' · ')}`);
    } catch (error) {
      setStatus(`.cr fehlgeschlagen: ${errorMessage(error)}`);
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  }, [exporting, report, renames, setExporting, setExportProgress, setStatus]);

  return (
    <>
      <header
        id="topbar"
        className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2"
      >
        <BrandCard />
        <div className="flex flex-wrap items-center gap-2">
          <ChangelogDialog />
          <Menubar>
            <Menu
              inMenubar
              tooltip="Datei-Menü"
              trigger={
                <Button variant="outline">
                  <FolderOpen size={16} aria-hidden="true" />
                  Datei
                </Button>
              }
            >
              <MenuItem
                disabled={exporting}
                onClick={() => fileInputRef.current?.click()}
              >
                <MapIcon size={15} aria-hidden="true" />
                Karte öffnen…
              </MenuItem>
              <MenuItem
                disabled={exporting || (!report && !loading)}
                onClick={reports.closeCurrentReport}
              >
                <X size={15} aria-hidden="true" />
                Karte schließen
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                disabled={!report || exporting}
                onClick={() => setNotesDialog('import')}
              >
                <NotebookText size={15} aria-hidden="true" />
                Notizen importieren…
              </MenuItem>
              <MenuItem
                disabled={!report || exporting}
                onClick={() => setNotesDialog('export')}
              >
                <NotebookPen size={15} aria-hidden="true" />
                Notizen exportieren…
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                disabled={!report || exporting}
                onClick={() => void exportCr()}
              >
                <FileDown size={15} aria-hidden="true" />
                CR exportieren
              </MenuItem>
              <MenuItem
                disabled={!report || exporting}
                onClick={() => setPngOpen(true)}
              >
                <ImageIcon size={15} aria-hidden="true" />
                PNG exportieren…
              </MenuItem>
            </Menu>

            <MapLibrary
              entries={reports.libraryEntries}
              activeReport={report ? snapshotId(report) : null}
              open={reports.libraryOpen}
              onOpenChange={reports.setLibraryOpen}
              onOpen={(id) => void reports.openStoredReport(id)}
              onDelete={(id) => void reports.deleteStoredReport(id)}
              disabled={exporting || loading || reports.libraryBusy}
              error={reports.libraryError}
            />

            <ViewMenu />
          </Menubar>

          <hr
            aria-orientation="vertical"
            className="mx-1 h-6 w-px shrink-0 border-0 bg-line"
          />

          {TOOLS.map(({ tool, id, label, Icon }) => (
            <Tooltip key={tool} label={label}>
              <Button
                variant="outline"
                id={id}
                aria-label={label}
                aria-pressed={overlayTool === tool}
                size="icon"
                disabled={!report || exporting}
                onClick={() => toggleTool(tool)}
              >
                <Icon size={16} aria-hidden="true" />
              </Button>
            </Tooltip>
          ))}
          <Tooltip label="Ganze Ebene einpassen">
            <Button
              variant="outline"
              aria-label="Karte einpassen"
              size="icon"
              disabled={!report}
              onClick={() => {
                const view = viewRef.current;
                if (!view) return;
                view.fit();
                setViewport(view.viewport);
              }}
            >
              <Fullscreen size={16} aria-hidden="true" />
            </Button>
          </Tooltip>
        </div>
        <Tooltip
          label={
            settings.sidebarOpen ? 'Sidebar ausblenden' : 'Sidebar einblenden'
          }
        >
          <Button
            variant="outline"
            aria-label={
              settings.sidebarOpen ? 'Sidebar ausblenden' : 'Sidebar einblenden'
            }
            size="icon"
            className="ml-auto"
            onClick={() =>
              setSettings((current) => ({
                ...current,
                sidebarOpen: !current.sidebarOpen,
              }))
            }
          >
            {settings.sidebarOpen ? (
              <PanelRightClose size={16} aria-hidden="true" />
            ) : (
              <PanelRightOpen size={16} aria-hidden="true" />
            )}
          </Button>
        </Tooltip>
      </header>
      <input
        ref={fileInputRef}
        type="file"
        accept=".cr,text/plain"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void reports.loadFile(file);
          event.target.value = '';
        }}
      />
    </>
  );
}
