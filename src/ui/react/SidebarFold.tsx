import { useAtomValue, useSetAtom } from 'jotai';
import type { ReactNode } from 'react';
import { viewSettingsAtom } from '../../state.ts';

type FoldSetting =
  | 'reportOpen'
  | 'regionOpen'
  | 'terrainOpen'
  | 'minimapOpen'
  | 'islandOpen';

interface SidebarFoldProps {
  id: 'reportbox' | 'regionbox' | 'legendbox' | 'minimapbox' | 'islandbox';
  title: string;
  setting: FoldSetting;
  action?: ReactNode;
  children: ReactNode;
}

/* Kleine Großbuchstaben-Label mit Dreieck, das beim Aufklappen kippt. Der
   erste Fold der Seitenleiste braucht keinen Top-Margin: das p-3 des <aside>
   ist schon der Abstand. */
const FOLD_SUMMARY =
  "mt-3 mb-1.5 flex cursor-pointer list-none items-center gap-1.5 text-[12px] tracking-[0.08em] text-muted uppercase [&::-webkit-details-marker]:hidden before:size-0 before:border-4 before:border-transparent before:border-l-current before:transition-transform before:duration-[120ms] before:ease-[ease] before:content-[''] [details[open]>&]:before:rotate-90 [#side>div>details:first-of-type>&]:mt-0";

/** Die Legacy-Folds bleiben nativ semantic und speichern ihren Zustand. */
export function SidebarFold({
  id,
  title,
  setting,
  action,
  children,
}: SidebarFoldProps) {
  const settings = useAtomValue(viewSettingsAtom);
  const setSettings = useSetAtom(viewSettingsAtom);
  const open = settings[setting];

  const fold = (
    <details
      id={id}
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next === open) return;
        setSettings((current) => ({ ...current, [setting]: next }));
      }}
    >
      <summary
        title={`${title} ein- und ausklappen`}
        className={`${FOLD_SUMMARY} ${action ? 'pr-8' : ''}`}
      >
        {title}
      </summary>
      {children}
    </details>
  );

  if (!action) return fold;

  return (
    <div className="relative">
      {fold}
      <div className="absolute right-0 -top-1">{action}</div>
    </div>
  );
}
