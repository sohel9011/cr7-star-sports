import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const win = window as Window & { __CR7_APP_READY__?: boolean };
if (!win.__CR7_APP_READY__) {
  win.__CR7_APP_READY__ = true;
  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
