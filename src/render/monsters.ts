/**
 * Pure rules for the monster signs (DESIGN.md §18): which sign stands for a
 * region and the hover text. No canvas in here.
 */
import {
  MONSTER_KINDS,
  MONSTER_RACES,
  type MonsterKind,
  type Region,
} from '../model.ts';

/** One sign per hex: dragon before sea serpent before undead, as csmapfx. */
export function monsterKind(region: Region): MonsterKind | null {
  const kinds = new Set(region.monsters?.map((m) => MONSTER_RACES.get(m.typ)));
  return MONSTER_KINDS.find((kind) => kinds.has(kind)) ?? null;
}

/** „Wyrme ×1, Ghaste ×40“, or null without monsters. */
export function monsterText(region: Region): string | null {
  if (!region.monsters?.length) return null;
  return region.monsters.map((m) => `${m.typ} ×${m.anzahl}`).join(', ');
}
