import { cn } from 'cn';
import { useAtomValue, useSetAtom } from 'jotai';
import type { ReactNode } from 'react';
import { viewSettingsAtom } from '../../state.ts';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './primitives.tsx';

type FoldSetting = 'reportOpen' | 'regionOpen' | 'terrainOpen' | 'minimapOpen';

interface SidebarFoldProps {
  id: 'reportbox' | 'regionbox' | 'legendbox' | 'minimapbox';
  title: string;
  setting: FoldSetting;
  action?: ReactNode;
  children: ReactNode;
}

/* Kleine Großbuchstaben-Label. Der Bericht sitzt direkt unter der Minimap
   und braucht keinen Top-Margin. */
const FOLD_TRIGGER =
  'mt-3 mb-1.5 text-[12px] tracking-[0.08em] text-muted uppercase';

/** Die Abschnitte der Seitenleiste speichern ihren Zustand. */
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
    <Collapsible
      id={id}
      open={open}
      onOpenChange={(next) =>
        setSettings((current) => ({ ...current, [setting]: next }))
      }
    >
      <CollapsibleTrigger
        title={`${title} ein- und ausklappen`}
        className={cn(
          FOLD_TRIGGER,
          id === 'reportbox' && 'mt-0',
          action && 'pr-8',
        )}
      >
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );

  if (!action) return fold;

  return (
    <div className="relative">
      {fold}
      <div className="absolute right-0 -top-1">{action}</div>
    </div>
  );
}
