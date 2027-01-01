import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/im-fell-english-sc/400.css';
import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import '@fontsource/spectral/500.css';
import '@fontsource/spectral/700.css';
import { HEX } from './config';

// Only the version that was asked for is fetched. Each has a function of its own: written as one
// choice, the build folds the two imports together and forgets the hex game's stylesheet.
const hex = () => import('./hex/HexApp');
const square = () => import('./App');
const App = lazy(import.meta.env.MODE === 'telefon' || HEX ? hex : square);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
