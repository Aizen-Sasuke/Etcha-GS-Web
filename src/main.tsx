import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {initPWAUpdateRegistration} from './hooks/usePWAUpdate.ts';
import './index.css';

initPWAUpdateRegistration();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
