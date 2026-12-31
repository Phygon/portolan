import { useEffect } from 'react';

/** Where a single letter means typing or type-ahead, not a command. */
const OWN_KEYS =
  'input, textarea, select, [contenteditable], [role="menu"], [role="menubar"], [role="listbox"], [role="dialog"], [role="alertdialog"]';

/**
 * Eine Taste drückt den Knopf, der sie in `aria-keyshortcuts` trägt: so gelten
 * dessen Zustand und Sperre auch für die Tastatur.
 */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { key, target } = event;
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat)
        return;
      if (event.defaultPrevented || !/^[a-z0-9]$/i.test(key)) return;
      if (target instanceof Element && target.closest(OWN_KEYS)) return;
      // hinter einem offenen Dialog passiert nichts
      if (document.querySelector('[role="dialog"], [role="alertdialog"]'))
        return;
      const combo = event.shiftKey ? `Shift+${key}` : key;
      const button = document.querySelector<HTMLButtonElement>(
        `button[aria-keyshortcuts~="${combo}" i]`,
      );
      if (!button) return;
      event.preventDefault();
      // mit Shift der Zweitbefehl des Knopfs, wie beim Rechtsklick
      if (event.shiftKey)
        button.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
        );
      else button.click();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
