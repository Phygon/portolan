// Eingebettete Schriften (nur lateinischer Zeichensatz): gleiches Bild auf
// jedem Rechner, auch im PNG-Export und offline.
import '@fontsource/alegreya/latin-400.css';
import '@fontsource/alegreya/latin-600.css';
import '@fontsource/alegreya/latin-600-italic.css';
import '@fontsource/alegreya/latin-700.css';
import '@fontsource/alegreya/latin-700-italic.css';
import '@fontsource/roboto/latin-400.css';
import '@fontsource/roboto/latin-500.css';
import '@fontsource/roboto/latin-600.css';
import '@fontsource/roboto/latin-700.css';
import '@fontsource/roboto-mono/latin-400.css';
import '@fontsource/roboto-mono/latin-500.css';

const FACES = [
  '400 1em Alegreya',
  '600 1em Alegreya',
  'italic 600 1em Alegreya',
  '700 1em Alegreya',
  'italic 700 1em Alegreya',
  '400 1em Roboto',
  '600 1em Roboto',
  '700 1em Roboto',
];

/**
 * Canvas text does not wait for web fonts: load what the map paints with
 * before anything is drawn. A font that fails leaves its fallback.
 */
export function loadFonts(): Promise<unknown> {
  return Promise.allSettled(FACES.map((face) => document.fonts.load(face)));
}
