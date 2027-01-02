import { escapeHtml, initials, apiRequest, setButtonBusy, toast, icon, isPhoneView } from '../api.js';
import { state, navigate, refreshBootstrap } from '../state.js';
import { firebaseSignOut } from '../firebaseClient.js';

let docMenuListenerBound = false;
let waFloatListenerBound = false;

function updateWaFloatPosition() {
  const waFloat = document.getElementById('wa-float-btn');
  const scrollNav = document.getElementById('mobile-scroll-nav');
  const footer = document.getElementById('site-footer');
  if (!footer) return;
  const isMobile = isPhoneView();
  const navH = isMobile ? 60 : 0;
  const rect = footer.getBoundingClientRect();
  const overlap = Math.max(0, window.innerHeight - navH - rect.top);
  const hero = document.querySelector('.hero');
  const inHero = Boolean(hero && hero.getBoundingClientRect().bottom > 120);
  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';
  const isMapPage = location.pathname === '/map';
  if (waFloat) {
    waFloat.classList.toggle('wa-float-hidden', inHero || isAuthPage || (isMapPage && isMobile));
    waFloat.style.bottom = `${(isMobile ? 72 : 22) + overlap}px`;
  }
  if (scrollNav) {
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const showNav = maxScroll > 200 && !inHero && !isAuthPage && !isMapPage;
    scrollNav.classList.toggle('scroll-nav-hidden', !showNav);
    const upBtn = scrollNav.querySelector('[data-scroll="top"]');
    const downBtn = scrollNav.querySelector('[data-scroll="bottom"]');
    if (upBtn) upBtn.classList.toggle('is-dim', window.scrollY < 160);
    if (downBtn) downBtn.classList.toggle('is-dim', window.scrollY >= maxScroll - 160);
    scrollNav.style.bottom = `${(isMobile ? 120 : 74) + overlap}px`;
  }
}

export function renderHeader() {
  const header = document.getElementById('site-header');
  if (!header) return;

  const path = location.pathname;
  const isHome =
    path === '/' ||
    path === '' ||
    path === '/login' ||
    path === '/register' ||
    path === '/contact' ||
    /^\/listings\/\d+\/?$/.test(path);
  header.classList.toggle('is-home', isHome);
  const siteName = state.settings.site_name || 'Thihariya Rent';
  const isActive = (target) => {
    if (target === '/') return path === '/' ? 'active' : '';
    return path.startsWith(target) ? 'active' : '';
  };

  const user = state.user;
  const isAdmin = Boolean(user && user.role === 'admin');
  const postHref = isAdmin ? '/admin' : user ? '/dashboard?tab=new' : '/register';
  const darkPostPages =
    path === '/listings' ||
    path === '/listings/' ||
    path === '/map' ||
    path === '/map/' ||
    path === '/about' ||
    path === '/about/';
  const phone = state.settings.contact_phone || '+94 77 412 8900';
  const waNum = phone.replace(/[^0-9]/g, '');

  let accountHtml = '';
  let mobileAuthHtml = '';
  if (user) {
    const avatarInner = user.avatar_url
      ? `<img class="avatar-sm" src="${escapeHtml(user.avatar_url)}" alt="${escapeHtml(user.name)}" />`
      : `<span class="avatar-sm">${escapeHtml(initials(user.name))}</span>`;
    if (isAdmin) {
      accountHtml = `
        <div class="user-menu" id="user-menu">
          <button type="button" class="user-trigger" id="user-menu-btn">
            ${avatarInner}
            <span>${escapeHtml(user.name.split(' ')[0])}</span>
          </button>
          <div class="user-dropdown">
            <a href="/admin" data-link><strong>Admin Panel</strong></a>
            <button type="button" id="logout-btn">Sign Out</button>
          </div>
        </div>
      `;
      mobileAuthHtml = `
        <div class="drawer-user">
          ${avatarInner}
          <div class="drawer-user-info">
            <strong>${escapeHtml(user.name)}</strong>
            <span>${escapeHtml(user.email || 'Super Admin')}</span>
          </div>
        </div>
        <div class="drawer-section-links">
          <a href="/admin" data-link class="${isActive('/admin')}">Admin Panel</a>
          <button type="button" id="mobile-logout-btn" class="drawer-logout">Sign Out</button>
        </div>
      `;
    } else {
      accountHtml = `
        <div class="user-menu" id="user-menu">
          <button type="button" class="user-trigger" id="user-menu-btn">
            ${avatarInner}
            <span>${escapeHtml(user.name.split(' ')[0])}</span>
          </button>
          <div class="user-dropdown">
            <a href="/dashboard" data-link>Dashboard</a>
            <a href="/dashboard?tab=new" data-link>Add Listing</a>
            <a href="/users/${user.id}" data-link>My Page</a>
            <a href="/dashboard?tab=profile" data-link>Profile</a>
            <button type="button" id="logout-btn">Sign Out</button>
          </div>
        </div>
      `;
      mobileAuthHtml = `
        <div class="drawer-user">
          ${avatarInner}
          <div class="drawer-user-info">
            <strong>${escapeHtml(user.name)}</strong>
            <span>${escapeHtml(user.email || '')}</span>
          </div>
        </div>
        <div class="drawer-section-links">
          <a href="/dashboard" data-link class="${isActive('/dashboard')}">Dashboard</a>
          <a href="/users/${user.id}" data-link class="${isActive(`/users/${user.id}`)}">My Page</a>
          <button type="button" id="mobile-logout-btn" class="drawer-logout">Sign Out</button>
        </div>
      `;
    }
  } else {
    accountHtml = `<a href="/login" data-link class="nav-link-plain">Sign In</a>`;
    mobileAuthHtml = `
      <div class="drawer-auth-btns">
        <a href="/login" data-link class="btn btn-dark btn-block">Sign In</a>
        <a href="/register" data-link class="btn btn-outline btn-block">Create Account</a>
      </div>
    `;
  }

  const telHref = phone.replace(/[^0-9+]/g, '');

  header.innerHTML = `
    <div class="container header-inner">
      <a href="/" data-link class="brand" aria-label="${escapeHtml(siteName)}">
        <img src="${isHome ? '/images/thihariya-rent-logo.png?v=3' : '/images/thihariya-rent-logo-black.png?v=3'}" alt="${escapeHtml(siteName)}" class="brand-logo" />
      </a>

      <nav class="nav-links" aria-label="Main">
        <a href="/" data-link class="${isActive('/')}">Home</a>
        <a href="/listings" data-link class="${isActive('/listings')}">Listings</a>
        <a href="/map" data-link class="${isActive('/map')}">Map</a>
        <a href="/about" data-link class="${isActive('/about')}">About</a>
        <a href="/contact" data-link class="${isActive('/contact')}">Contact</a>
      </nav>

      <div class="header-actions">
        ${accountHtml}
        ${isAdmin ? `<a href="/admin" data-link class="btn ${!isHome && darkPostPages ? 'btn-dark header-post-dark' : 'btn-yellow'} header-post-btn" style="font-size:28px;">ADMIN</a>` : `<a href="${postHref}" data-link class="btn ${!isHome && darkPostPages ? 'btn-dark header-post-dark' : 'btn-yellow'} header-post-btn">POST</a>`}
      </div>

      <button type="button" class="mobile-menu-btn" id="mobile-menu-btn" aria-label="Open menu">MENU</button>
    </div>
  `;

  // Render mobile bottom navigation bar (<= 720px) with center + Post action
  let bottomNav = document.getElementById('mobile-bottom-nav');
  if (!bottomNav) {
    bottomNav = document.createElement('nav');
    bottomNav.id = 'mobile-bottom-nav';
    bottomNav.className = 'mobile-bottom-nav';
    bottomNav.setAttribute('aria-label', 'Bottom navigation');
    document.body.appendChild(bottomNav);
  }
  const acctHref = isAdmin ? '/admin' : user ? '/dashboard' : '/login';
  const acctLabel = isAdmin ? 'Admin' : user ? 'Account' : 'Sign In';
  const acctActive = isAdmin ? isActive('/admin') : user ? isActive('/dashboard') : isActive('/login') || isActive('/register');
  bottomNav.innerHTML = `
    <a href="/" data-link class="bnav-item ${isActive('/')}">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M3 11 12 3l9 8"/><path d="M5 10v11h14V10"/></svg>
      <span>Home</span>
    </a>
    <a href="/listings" data-link class="bnav-item ${isActive('/listings')}">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
      <span>Listings</span>
    </a>
    <a href="${postHref}" data-link class="bnav-post" aria-label="Post a listing" title="Post">
      <img src="/images/tire-wheel.png" alt="" class="bnav-tire-spin" aria-hidden="true" />
      <span class="bnav-tire-hub" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="square"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </span>
    </a>
    <a href="/map" data-link class="bnav-item ${isActive('/map')}">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 1.8c-3.15 0-5.7 2.48-5.7 5.55 0 4.05 4.85 8.2 5.13 8.44.32.28.82.28 1.14 0 .28-.24 5.13-4.39 5.13-8.44 0-3.07-2.55-5.55-5.7-5.55Zm0 7.75a2.25 2.25 0 1 1 0-4.5 2.25 2.25 0 0 1 0 4.5Z" fill="currentColor"/>
        <ellipse cx="12" cy="17.5" rx="3.1" ry="1.05" stroke="currentColor" stroke-width="1.5"/>
        <path d="M6.4 15.1 3.4 16.1 2 21.4l6.5-1.7 7 1.9 6.5-1.9-1.4-5.2-3-.8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 19.7v-2.8M15.5 21.6v-2.9" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity="0.65"/>
      </svg>
      <span>Map</span>
    </a>
    <a href="${acctHref}" data-link class="bnav-item ${acctActive}">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/></svg>
      <span>${acctLabel}</span>
    </a>
  `;

  // Render mobile side drawer on document.body so it sits above Leaflet maps & floating buttons
  document.getElementById('mobile-drawer-backdrop')?.remove();
  document.getElementById('mobile-drawer-layers')?.remove();
  document.getElementById('mobile-nav-drawer')?.remove();
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';

  const backdrop = document.createElement('div');
  backdrop.id = 'mobile-drawer-backdrop';
  backdrop.className = 'mobile-drawer-backdrop';

  const layers = document.createElement('div');
  layers.id = 'mobile-drawer-layers';
  layers.className = 'drawer-layers';
  layers.setAttribute('aria-hidden', 'true');
  layers.innerHTML = `
    <span class="drawer-layer layer-yellow"></span>
    <span class="drawer-layer layer-dark"></span>
  `;

  const navArrow = `<svg class="drawer-nav-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="square" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
  const navItems = [
    ['/', 'Home'],
    ['/listings', 'Listings'],
    ['/map', 'Map'],
    ['/about', 'About'],
    ['/contact', 'Contact'],
  ];

  const drawerStateCls = isAdmin ? 'is-admin' : user ? 'is-user' : 'is-guest';
  const drawer = document.createElement('aside');
  drawer.id = 'mobile-nav-drawer';
  drawer.className = `mobile-drawer ${drawerStateCls}`;
  drawer.setAttribute('aria-label', 'Mobile navigation');
  drawer.innerHTML = `
    <div class="drawer-head">
      <span class="drawer-title">MENU</span>
      <button type="button" class="drawer-close" id="drawer-close-btn" aria-label="Close menu">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>
      </button>
    </div>

    <div class="drawer-body">
      <nav class="drawer-nav" aria-label="Pages">
        ${navItems
          .map(
            ([href, label], idx) => `
          <a href="${href}" data-link class="${isActive(href)}" style="--i:${idx};">
            <span class="drawer-nav-label">${label}</span>
            ${navArrow}
          </a>
        `
          )
          .join('')}
      </nav>

      <div class="drawer-bottom">
        ${isAdmin ? '' : `<a href="${postHref}" data-link class="btn btn-dark btn-block drawer-post-btn">POST LISTING</a>`}
        <div class="drawer-account">
          ${mobileAuthHtml}
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(layers);
  document.body.appendChild(drawer);

  const userMenu = document.getElementById('user-menu');
  const userMenuBtn = document.getElementById('user-menu-btn');
  if (userMenu && userMenuBtn) {
    userMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      userMenu.classList.toggle('open');
    });
  }
  if (!docMenuListenerBound) {
    docMenuListenerBound = true;
    document.addEventListener('click', () => {
      document.getElementById('user-menu')?.classList.remove('open');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.getElementById('mobile-nav-drawer')?.classList.remove('open');
        document.getElementById('mobile-drawer-layers')?.classList.remove('open');
        document.getElementById('mobile-drawer-backdrop')?.classList.remove('open');
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      }
    });
  }

  const closeDrawer = () => {
    drawer.classList.remove('open');
    layers.classList.remove('open');
    backdrop.classList.remove('open');
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
  };
  const openDrawer = () => {
    backdrop.classList.add('open');
    layers.classList.add('open');
    drawer.classList.add('open');
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  };

  document.getElementById('mobile-menu-btn')?.addEventListener('click', openDrawer);
  document.getElementById('drawer-close-btn')?.addEventListener('click', closeDrawer);
  backdrop.addEventListener('click', closeDrawer);
  drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeDrawer));

  const doLogout = async (e) => {
    const btn = e?.currentTarget;
    if (btn?.disabled) return;
    const done = setButtonBusy(btn, 'Signing out...');
    try {
      await firebaseSignOut().catch(() => {});
      await apiRequest('/api/auth/logout', { method: 'POST' });
      state.pendingFirebaseReg = null;
      await refreshBootstrap();
      renderHeader();
      toast('Signed out.');
      navigate('/');
    } catch (err) {
      toast(err.message, 'error');
      done();
    }
  };

  document.getElementById('logout-btn')?.addEventListener('click', doLogout);
  document.getElementById('mobile-logout-btn')?.addEventListener('click', doLogout);
}

export function renderBannerSocial() {
  const phone = state.settings.contact_phone || '+94 77 412 8900';
  const waNum = phone.replace(/[^0-9]/g, '');
  return `
    <div class="banner-social" aria-label="Social media">
      <a href="https://facebook.com" target="_blank" rel="noopener" aria-label="Facebook" title="Facebook">${icon.facebookMono}</a>
      <a href="https://instagram.com" target="_blank" rel="noopener" aria-label="Instagram" title="Instagram">${icon.instagramMono}</a>
      ${waNum ? `<a href="https://wa.me/${escapeHtml(waNum)}" target="_blank" rel="noopener" aria-label="WhatsApp" title="WhatsApp">${icon.whatsappMono}</a>` : ''}
    </div>
  `;
}

export function renderFooter() {
  const footer = document.getElementById('site-footer');
  if (!footer) return;
  const s = state.settings;
  const siteName = s.site_name || 'Thihariya Rent';
  const phone = s.contact_phone || '+94 77 412 8900';
  const waNum = phone.replace(/[^0-9]/g, '');
  const telHref = phone.replace(/[^0-9+]/g, '');
  const waIconBig = `<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><path fill="#ffffff" d="M16 3C8.82 3 3 8.82 3 16c0 2.38.64 4.71 1.85 6.75L3 29l6.43-1.78A12.94 12.94 0 0 0 16 29c7.18 0 13-5.82 13-13S23.18 3 16 3Zm0 23.6c-2.16 0-4.27-.58-6.11-1.68l-.44-.26-3.82 1.06 1.02-3.72-.29-.46A10.58 10.58 0 0 1 5.4 16C5.4 10.15 10.15 5.4 16 5.4S26.6 10.15 26.6 16 21.85 26.6 16 26.6Zm5.81-7.92c-.32-.16-1.88-.93-2.17-1.03-.29-.11-.5-.16-.72.16-.21.32-.82 1.03-1.01 1.24-.18.21-.37.24-.69.08-.32-.16-1.34-.49-2.55-1.57-.94-.84-1.58-1.88-1.76-2.2-.19-.32-.02-.49.14-.65.14-.14.32-.37.48-.56.16-.18.21-.32.32-.53.1-.21.05-.4-.03-.56-.08-.16-.72-1.72-.98-2.36-.26-.62-.52-.54-.72-.55h-.61c-.21 0-.56.08-.85.4-.29.32-1.11 1.09-1.11 2.65s1.14 3.07 1.3 3.28c.16.21 2.24 3.42 5.42 4.79.76.33 1.35.52 1.81.67.76.24 1.45.21 2 .13.61-.09 1.88-.77 2.15-1.51.26-.74.26-1.38.18-1.51-.08-.13-.29-.21-.61-.37Z"/></svg>`;

  footer.innerHTML = `
    <div class="container footer-row">
      <a href="/" data-link class="footer-brand-link" aria-label="${escapeHtml(siteName)}">
        <img src="/images/thihariya-rent-logo.png?v=3" alt="${escapeHtml(siteName)}" class="footer-logo" />
      </a>

      <nav class="footer-nav" aria-label="Footer">
        <a href="/listings?category=vehicle" data-link>Vehicles</a>
        <a href="/listings?category=house" data-link>Properties</a>
        <a href="/map" data-link>Map</a>
        <a href="/about" data-link>About</a>
        <a href="/contact" data-link>Contact</a>
      </nav>

      <div class="footer-meta-group">
        <div class="footer-social">
          <a href="https://facebook.com" target="_blank" rel="noopener" aria-label="Facebook" title="Facebook">${icon.facebookMono}</a>
          <a href="https://instagram.com" target="_blank" rel="noopener" aria-label="Instagram" title="Instagram">${icon.instagramMono}</a>
          ${waNum ? `<a href="https://wa.me/${escapeHtml(waNum)}" target="_blank" rel="noopener" aria-label="WhatsApp" title="WhatsApp">${icon.whatsappMono}</a>` : ''}
        </div>
        <span class="footer-sep" aria-hidden="true">|</span>
        <a href="tel:${escapeHtml(telHref)}" class="footer-phone">${escapeHtml(phone)}</a>
        <span class="footer-sep" aria-hidden="true">|</span>
        <a href="https://echilion.com" target="_blank" rel="noopener" class="footer-powered" aria-label="Powered by Echilion">
          <span>Powered by</span>
          <img src="/images/echilion-logo.png" alt="Echilion" />
        </a>
      </div>
    </div>
  `;

  let waFloat = document.getElementById('wa-float-btn');
  if (!waFloat && waNum) {
    waFloat = document.createElement('a');
    waFloat.id = 'wa-float-btn';
    waFloat.className = 'wa-float';
    waFloat.target = '_blank';
    waFloat.rel = 'noopener';
    waFloat.setAttribute('aria-label', 'Chat on WhatsApp');
    waFloat.innerHTML = waIconBig;
    document.body.appendChild(waFloat);
  }
  if (waFloat && waNum) {
    waFloat.href = `https://wa.me/${waNum}`;
  }

function getSectionStops() {
  const headerH = document.getElementById('site-header')?.offsetHeight || 58;
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const nodes = document.querySelectorAll(
    '#app-root .fold-screen, #app-root > section, #app-root > .ad-slot, #app-root > .page-banner, #app-root .map-workspace, #site-footer'
  );
  const raw = [0];
  nodes.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.height < 40) return;
    const target = Math.max(0, Math.min(maxScroll, Math.round(r.top + window.scrollY - headerH)));
    raw.push(target);
  });
  raw.push(maxScroll);
  raw.sort((a, b) => a - b);
  const stops = [];
  for (const y of raw) {
    if (!stops.length || y - stops[stops.length - 1] > 48) stops.push(y);
  }
  return stops;
}

  let scrollNav = document.getElementById('mobile-scroll-nav');
  if (!scrollNav) {
    scrollNav = document.createElement('div');
    scrollNav.id = 'mobile-scroll-nav';
    scrollNav.className = 'mobile-scroll-nav';
    scrollNav.setAttribute('aria-label', 'Scroll page');
    scrollNav.innerHTML = `
      <button type="button" data-scroll="top" aria-label="Previous section" title="Previous section">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><polyline points="6 15 12 9 18 15"/></svg>
      </button>
      <button type="button" data-scroll="bottom" aria-label="Next section" title="Next section">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
    `;
    scrollNav.querySelector('[data-scroll="top"]').addEventListener('click', () => {
      const stops = getSectionStops();
      const y = window.scrollY;
      const prev = [...stops].reverse().find((s) => s < y - 24);
      window.scrollTo({ top: prev ?? 0, behavior: 'smooth' });
    });
    scrollNav.querySelector('[data-scroll="bottom"]').addEventListener('click', () => {
      const stops = getSectionStops();
      const y = window.scrollY;
      const next = stops.find((s) => s > y + 24);
      window.scrollTo({ top: next ?? stops[stops.length - 1], behavior: 'smooth' });
    });
    document.body.appendChild(scrollNav);
  }

  if (!waFloatListenerBound) {
    waFloatListenerBound = true;
    window.addEventListener('scroll', updateWaFloatPosition, { passive: true });
    window.addEventListener('resize', updateWaFloatPosition, { passive: true });
    if (window.ResizeObserver) {
      new ResizeObserver(updateWaFloatPosition).observe(document.body);
    }
  }
  requestAnimationFrame(updateWaFloatPosition);
  setTimeout(updateWaFloatPosition, 160);
}
