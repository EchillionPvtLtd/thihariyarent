import { PHONE_MEDIA } from './api.js';
import { refreshBootstrap, setRouter, interceptLinks, state } from './state.js';
import { renderHeader, renderFooter } from './components/header.js';
import { initCustomSelect } from './components/customSelect.js';
import { renderHome } from './pages/home.js';
import { renderListings } from './pages/listings.js';
import { renderListingDetail } from './pages/listingDetail.js';
import { renderMapPage } from './pages/mapPage.js';
import { renderLogin, renderRegister } from './pages/auth.js';
import { renderUserPage } from './pages/userPage.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderAdmin } from './pages/admin.js';
import { renderAbout, renderContact } from './pages/staticPages.js';

async function route() {
  const root = document.getElementById('app-root');
  if (!root) return;

  const path = location.pathname;
  const params = new URLSearchParams(location.search);
  const adminEditingListing =
    path === '/dashboard' &&
    Boolean(state.user && state.user.role === 'admin') &&
    (params.has('edit') || params.get('tab') === 'new');
  const isAdminRoute =
    path === '/admin' || (path === '/dashboard' && state.user && state.user.role === 'admin' && !adminEditingListing);
  const isAccountRoute = path === '/dashboard' && Boolean(state.user && (state.user.role !== 'admin' || adminEditingListing));
  const isMapRoute = path === '/map';
  document.body.classList.toggle('is-admin-page', isAdminRoute);
  document.body.classList.toggle('is-account-page', isAccountRoute);
  document.body.classList.toggle('is-map-page', isMapRoute);

  renderHeader();
  renderFooter();

  if (path === '/' || path === '') {
    document.title = 'Thihariya Rent | Vehicles & Properties for Rent';
    await renderHome(root);
    return;
  }
  if (path === '/listings') {
    document.title = 'Listings | Thihariya Rent';
    await renderListings(root, params);
    return;
  }
  const listingMatch = path.match(/^\/listings\/(\d+)$/);
  if (listingMatch) {
    document.title = 'Listing Details | Thihariya Rent';
    await renderListingDetail(root, listingMatch[1]);
    return;
  }
  if (path === '/map') {
    document.title = 'Map View | Thihariya Rent';
    await renderMapPage(root, params);
    return;
  }
  const userMatch = path.match(/^\/users\/(\d+)$/);
  if (userMatch) {
    document.title = 'Owner Profile | Thihariya Rent';
    await renderUserPage(root, userMatch[1]);
    return;
  }
  if (path === '/login') {
    document.title = 'Sign In | Thihariya Rent';
    renderLogin(root);
    return;
  }
  if (path === '/register') {
    document.title = 'Create Account | Thihariya Rent';
    renderRegister(root);
    return;
  }
  if (path === '/dashboard') {
    if (state.user && state.user.role === 'admin' && !adminEditingListing) {
      history.replaceState({}, '', '/admin');
      document.title = 'Admin Panel | Thihariya Rent';
      await renderAdmin(root, new URLSearchParams());
      return;
    }
    document.title = adminEditingListing ? 'Admin Listing Editor | Thihariya Rent' : 'My Dashboard | Thihariya Rent';
    await renderDashboard(root, params);
    return;
  }
  if (path === '/admin') {
    document.title = 'Admin Panel | Thihariya Rent';
    await renderAdmin(root, params);
    return;
  }
  if (path === '/about') {
    document.title = 'About Us | Thihariya Rent';
    renderAbout(root);
    return;
  }
  if (path === '/contact') {
    document.title = 'Contact Us | Thihariya Rent';
    renderContact(root);
    return;
  }

  // Fallback home
  await renderHome(root);
}

setRouter(route);
interceptLinks(document);
initCustomSelect();
window.addEventListener('popstate', route);

// Block long-press context menu and image drag popups on mobile/touch devices
const isMobileTouch = () =>
  window.matchMedia(`${PHONE_MEDIA}, (pointer: coarse)`).matches;
window.matchMedia(PHONE_MEDIA).addEventListener?.('change', () => {
  renderHeader();
});
const isEditableTarget = (el) =>
  Boolean(el && el.closest && el.closest('input, textarea, select, [contenteditable="true"]'));

document.addEventListener(
  'contextmenu',
  (e) => {
    if (isMobileTouch() && !isEditableTarget(e.target)) {
      e.preventDefault();
    }
  },
  { passive: false }
);

document.addEventListener('dragstart', (e) => {
  if (isMobileTouch() && !isEditableTarget(e.target)) {
    e.preventDefault();
  }
});

const splashStart = performance.now();

function hideSplash() {
  const splash = document.getElementById('app-splash');
  if (!splash) return;
  const elapsed = performance.now() - splashStart;
  const delay = Math.max(0, 380 - elapsed);
  setTimeout(() => {
    splash.classList.add('is-hidden');
    setTimeout(() => splash.remove(), 340);
  }, delay);
}

function setOfflineVisible(show) {
  const el = document.getElementById('offline-overlay');
  if (!el) return;
  if (!show) {
    el.hidden = true;
    el.innerHTML = '';
    document.body.style.overflow = '';
    return;
  }
  if (!el.hidden) return;
  el.innerHTML = `
    <img src="/images/thihariya-rent-logo.png?v=3" alt="Thihariya Rent" class="offline-logo" />
    <div class="offline-card">
      <div class="offline-icon-box" aria-hidden="true">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 8.82a15 15 0 0 1 4.17-2.65" />
          <path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" />
          <path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" />
          <path d="M5 13a10 10 0 0 1 5.24-2.76" />
          <path d="M8.5 16.43a5 5 0 0 1 7 0" />
          <line x1="12" y1="20" x2="12.01" y2="20" />
          <line x1="2" y1="2" x2="22" y2="22" />
        </svg>
      </div>
      <h1>No Internet Connection</h1>
      <p>Check your Wi-Fi or mobile data and try again to continue browsing Thihariya Rent.</p>
      <button type="button" class="btn btn-yellow btn-block" id="offline-retry-btn">Try Again</button>
      <div class="offline-status" id="offline-status"></div>
    </div>
  `;
  el.hidden = false;
  document.body.style.overflow = 'hidden';
  const btn = el.querySelector('#offline-retry-btn');
  const status = el.querySelector('#offline-status');
  btn?.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Checking...';
    if (status) status.textContent = '';
    try {
      const res = await fetch('/api/bootstrap', { cache: 'no-store' });
      if (res.ok) {
        setOfflineVisible(false);
        await refreshBootstrap();
        await route();
        return;
      }
    } catch {}
    if (status) status.textContent = 'Still offline. Please check your connection.';
    btn.disabled = false;
    btn.textContent = 'Try Again';
  });
}

window.addEventListener('offline', () => setOfflineVisible(true));
window.addEventListener('online', async () => {
  setOfflineVisible(false);
  try {
    await refreshBootstrap();
    await route();
  } catch {}
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

(async () => {
  try {
    if (!navigator.onLine) {
      setOfflineVisible(true);
      return;
    }
    await refreshBootstrap();
  } catch (err) {
    console.error('Bootstrap error:', err);
    if (!navigator.onLine || err?.isOffline || err?.status === 503) {
      setOfflineVisible(true);
      return;
    }
  } finally {
    hideSplash();
  }
  await route();
})();
