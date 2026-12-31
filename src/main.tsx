import { createRoot } from 'react-dom/client';

import App from './App.tsx';
import { loadFonts } from './fonts.ts';

const root = document.getElementById('root');
if (!root) throw new Error('React root fehlend');

void loadFonts().then(() => createRoot(root).render(<App />));
