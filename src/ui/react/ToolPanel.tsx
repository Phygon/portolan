import { useSetAtom } from 'jotai';
import type { ReactNode } from 'react';

import { overlayToolAtom } from '../../state.ts';

interface ToolPanelProps {
  id: string;
  label: string;
  active: boolean;
  children: ReactNode;
}

/** Schwebendes Werkzeug-Panel oben rechts über der Karte. Ein Rechtsklick
 * beendet das Werkzeug, außer in einem Eingabefeld (Browser-Menü). */
export function ToolPanel({ id, label, active, children }: ToolPanelProps) {
  const setOverlayTool = useSetAtom(overlayToolAtom);
  return (
    <section
      id={id}
      aria-label={label}
      hidden={!active}
      className={
        active
          ? 'absolute right-3 top-3 z-30 grid w-60 gap-2 rounded-md border border-line bg-panel p-2.5 shadow-[0_8px_20px_rgb(0_0_0/0.45)]'
          : 'hidden'
      }
      onContextMenu={(event) => {
        if (!active || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        setOverlayTool('none');
      }}
    >
      {children}
    </section>
  );
}
