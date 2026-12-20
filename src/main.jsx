import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { registerPWA } from './pwa.js';

registerPWA();

// Senkronizasyon sunucusu yalnızca https://scout.serli.net'ten gelen isteklere veri verir.
// Uygulama başka bir adresten (github.io, http://, www.) açıldıysa veriler boş, girişler "bulunamadı" görünür:
// doğru adrese yönlendir (ana ekrana eski adresle eklenmiş kısayollar için).
const HOME = 'scout.serli.net';
const h = location.hostname;
if (h.endsWith('github.io') || h === `www.${HOME}` || (h === HOME && location.protocol === 'http:')) {
  const path = h.endsWith('github.io') ? location.pathname.replace(/^\/[^/]+/, '') || '/' : location.pathname;
  location.replace(`https://${HOME}${path}${location.search}${location.hash}`);
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
