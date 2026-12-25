import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/600.css';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/500.css';
import '@fontsource/montserrat/600.css';
import './styles.css';
import { Capacitor } from '@capacitor/core';
import { TenantProvider, useTenant } from './tenant';
import { AuthProvider } from './auth';
import App from './App';
import SalonPicker from './pages/SalonPicker';
import PlatformApp from './pages/platform/PlatformApp';

/** Shows the salon picker until a salon is known, then the salon app. */
function Gate() {
  const { status } = useTenant();
  if (status === 'loading') return <Splash />;
  if (status === 'none') return <SalonPicker />;
  return <AuthProvider><App /></AuthProvider>;
}

export const Splash = () => <div className="auth-page"><div className="spinner" /></div>;

// /plataforma = SaaS owner console (no salon needed); everything else is a salon app.
const isPlatform = location.pathname.startsWith('/plataforma');

/** Offline demo build: starts the in-app API first (no server needed). */
async function start() {
  if (import.meta.env.VITE_DEMO === 'true') {
    const { installDemo } = await import('./demo/install.js');
    await installDemo();
  }
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <BrowserRouter>
        {isPlatform ? <PlatformApp /> : <TenantProvider><Gate /></TenantProvider>}
      </BrowserRouter>
    </React.StrictMode>,
  );
}
start();

if ('serviceWorker' in navigator && import.meta.env.PROD && !Capacitor.isNativePlatform() && import.meta.env.VITE_DEMO !== 'true') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
