import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  FileDown,
  FolderOpen,
  Image as ImageIcon,
  Map as MapIcon,
  NotebookPen,
  NotebookText,
  PanelRightClose,
  PanelRightOpen,
  X,
} from 'lucide-react';
import { useCallback, useRef } from 'react';

import {
  buildReportExport,
  exportFilename,
  patchesForRenames,
  saveBlob,
} from '../../export/export.ts';
import { snapshotId } from '../../persistence.ts';
import {
  exportingAtom,
  exportProgressAtom,
  islandRenamesAtom,
  loadingAtom,
  notesDialogAtom,
  pngDialogOpenAtom,
  reportAtom,
  statusAtom,
  viewSettingsAtom,
} from '../../state.ts';
import { BrandCard } from './BrandCard.tsx';
import { ChangelogDialog } from './ChangelogDialog.tsx';
import { errorMessage, megabytes } from './format.ts';
import { LoadedMap } from './LoadedMap.tsx';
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
import { ViewZoom } from './ViewZoom.tsx';

interface TopBarProps {
  reports: Reports;
}

export function TopBar({ reports }: TopBarProps) {
  const report = useAtomValue(reportAtom);
  const loading = useAtomValue(loadingAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const [settings, setSettings] = useAtom(viewSettingsAtom);
  const [exporting, setExporting] = useAtom(exportingAtom);
  const setStatus = useSetAtom(statusAtom);
  const setPngOpen = useSetAtom(pngDialogOpenAtom);
  const setNotesDialog = useSetAtom(notesDialogAtom);
  const setExportProgress = useSetAtom(exportProgressAtom);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
                  <span className="max-sm:sr-only">Datei</span>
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

          <ViewZoom />
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-3">
          <LoadedMap />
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
