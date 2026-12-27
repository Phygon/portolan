export const $ = <T extends Element>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as unknown as T;
};

export function togglePanel(panel: HTMLElement, open: boolean): void {
  panel.classList.toggle('hidden', !open);
  panel.classList.toggle('flex', open);
}
