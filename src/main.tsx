import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';

// The scene has its own boundary (a WebGL failure must not take the panel and
// the 2D map down with it); this one keeps a failure anywhere else — a D3 path,
// the distortion metric — from leaving a blank page.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary message="Не удалось отобразить приложение.">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
