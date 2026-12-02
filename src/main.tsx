import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then(async (regs) => {
        if (regs.length === 0) return;
        await Promise.all(regs.map((r) => r.unregister()));
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if (hadController && !sessionStorage.getItem('midad_sw_cleaned')) {
          sessionStorage.setItem('midad_sw_cleaned', '1');
          window.location.reload();
        }
      })
      .catch(() => {});
  } else {
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.startsWith('workbox-') || k.startsWith('pages-cache') || k.startsWith('public-home-cache'))
              .map((k) => caches.delete(k))
          )
        )
        .catch(() => {});
    }
    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          registration.update().catch(() => {});
        }
      },
      onNeedRefresh() {
        void updateSW(true);
      },
    });
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing || sessionStorage.getItem('midad_prod_sw_reloaded')) return;
      refreshing = true;
      sessionStorage.setItem('midad_prod_sw_reloaded', '1');
      window.location.reload();
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
