import { decodeMap, encodeMap } from './cr/binary.ts';
import type { CrSummary } from './cr/parse.ts';
import type { Region } from './model.ts';
import type { IslandRenames } from './render/islands.ts';
import {
  clearSession,
  type FlagStore,
  type MapSession,
  type ReportSave,
  readIslandNames,
  readReport,
  readSession,
  readStoredReport,
  reportId,
  type StoredReport,
  writeReport,
  writeSession,
} from './settings.ts';

export interface ReportSnapshot {
  name: string;
  bytes: ArrayBuffer;
  summary: CrSummary;
}

export interface ViewportSnapshot {
  plane: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface RestoredReport {
  stored: StoredReport;
  session: MapSession;
}

/** Storage can be refused in private mode; every adapter then uses defaults. */
export function browserStore(): FlagStore | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function snapshotId(snapshot: ReportSnapshot): string {
  return reportId(snapshot.name, snapshot.summary.turn);
}

export function readSnapshotRenames(snapshot: ReportSnapshot): IslandRenames {
  return readIslandNames(snapshot.summary.game ?? '', browserStore());
}

/** Store the original bytes and, where possible, the fast binary representation. */
export async function saveReportSnapshot(
  snapshot: ReportSnapshot,
): Promise<ReportSave> {
  let binary: Uint8Array<ArrayBuffer> | null = null;
  try {
    binary = encodeMap(snapshot.summary);
  } catch {
    // The original bytes are still enough; a later visit parses them again.
  }
  return writeReport({
    report: snapshotId(snapshot),
    name: snapshot.name,
    turn: snapshot.summary.turn ?? null,
    savedAt: Date.now(),
    binary,
    data: new Uint8Array(snapshot.bytes),
    regions: snapshot.summary.regions.length,
  });
}

export function saveSessionSnapshot(
  snapshot: ReportSnapshot,
  viewport: ViewportSnapshot,
  selected: Region | null,
  prompt?: {
    route: string;
    ansStack: { line: string; value: number }[];
    origin?: { x: number; y: number; plane: number };
  },
): void {
  writeSession(
    {
      report: snapshotId(snapshot),
      name: snapshot.name,
      ...viewport,
      ...(prompt?.route ? { route: prompt.route } : {}),
      ...(prompt?.origin ? { origin: prompt.origin } : {}),
      ...(selected
        ? { sel: { x: selected.x, y: selected.y, plane: selected.plane } }
        : {}),
      ...(prompt && prompt.ansStack.length > 0
        ? { ansStack: prompt.ansStack }
        : {}),
    },
    browserStore(),
  );
}

export function clearSavedSession(): void {
  clearSession(browserStore());
}

/** The last open map is restored only when its session still names that map. */
export async function readLastReport(): Promise<RestoredReport | null> {
  const store = browserStore();
  const session = readSession(store);
  if (!session) return null;
  const newest = await readReport(store);
  if (!newest) return null;
  // Several library entries may exist. The session names the exact map;
  // newest-first ordering must not prevent restoring that map after a switch.
  const stored =
    newest.report === session.report
      ? newest
      : await readStoredReport(session.report);
  if (!stored) return null;
  return { stored, session };
}

export function restoredBytes(stored: StoredReport): ArrayBuffer {
  return stored.data.buffer.slice(
    stored.data.byteOffset,
    stored.data.byteOffset + stored.data.byteLength,
  ) as ArrayBuffer;
}

export function restoredSummary(stored: StoredReport): CrSummary | null {
  return stored.binary ? decodeMap(stored.binary) : null;
}
