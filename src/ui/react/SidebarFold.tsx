import { cn } from 'cn';
import { useAtomValue, useSetAtom } from 'jotai';
import type { ReactNode } from 'react';
import { viewSettingsAtom } from '../../state.ts';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './primitives.tsx';

type FoldSetting = 'regionOpen' | 'terrainOpen' | 'minimapOpen';

interface SidebarFoldProps {
  id: 'regionbox' | 'legendbox' | 'minimapbox';
  title: string;
  setting: FoldSetting;
  action?: ReactNode;
  children: ReactNode;
}

/* Kleine Großbuchstaben-Label. Die Minimap steht ganz oben
   und braucht keinen Top-Margin. */
const FOLD_TRIGGER =
  'min-h-6 text-[12px] tracking-[0.08em] text-muted uppercase font-heading chart:text-sm chart:font-bold';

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
      <h2 className={cn('mt-3 mb-1.5', id === 'minimapbox' && 'mt-0')}>
        <CollapsibleTrigger className={cn(FOLD_TRIGGER, action && 'pr-8')}>
          {title}
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );

  if (!action) return fold;

  return (
    <div className="relative">
      {fold}
      <div className="absolute right-0 top-0">{action}</div>
    </div>
  );
}
