import { apiRequest, escapeHtml, formatPrice, formatUnit, icon, spinnerHtml } from '../api.js';
import { state, navigate } from '../state.js';
import { renderListingCard, renderShopCard, renderAdBanner } from '../components/cards.js';
import { createPinIcon, buildPinPopupHtml, addTileLayer } from '../components/mapHelper.js';

export async function renderHome(root) {
  const settings = state.settings;
  const areas = state.locations.areas || [];
  const waNum = (settings.contact_phone || '+94 77 412 8900').replace(/[^0-9]/g, '');

  root.innerHTML = `
    <div class="fold-screen">
      <section class="hero" style="background-image:url('/images/hero-banner.jpg')">
        <div class="container hero-inner">
          <div class="hero-photo-box" style="background-image:url('/images/hero-banner.jpg')">
            <h1 class="hero-title">${escapeHtml(settings.hero_title || 'Rent Vehicles & Properties in Thihariya & Nearby')}</h1>
            <span class="hero-corner-cut hero-corner-cut-l" aria-hidden="true"></span>
            <span class="hero-corner-cut hero-corner-cut-r" aria-hidden="true"></span>
            <a href="/about" data-link class="hero-corner-btn hero-corner-about" aria-label="About us" title="About">
              <svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12Zm8.706-1.442c1.146-.573 2.437.463 2.126 1.706l-.709 2.836.042-.02a.75.75 0 0 1 .67 1.34l-.04.022c-1.147.573-2.438-.463-2.127-1.706l.71-2.836-.042.02a.75.75 0 1 1-.671-1.34l.041-.022ZM12 9a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z" clip-rule="evenodd"/></svg>
            </a>
            <a href="/contact" data-link class="hero-corner-btn hero-corner-contact" aria-label="Contact us" title="Contact">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M1.5 4.5a3 3 0 0 1 3-3h1.372c.86 0 1.61.586 1.819 1.42l1.105 4.423a1.875 1.875 0 0 1-.694 1.955l-1.293.97c-.135.101-.164.249-.126.352a11.285 11.285 0 0 0 6.697 6.697c.103.038.25.009.352-.126l.97-1.293a1.875 1.875 0 0 1 1.955-.694l4.423 1.105c.834.209 1.42.959 1.42 1.82V19.5a3 3 0 0 1-3 3h-2.25C8.552 22.5 1.5 15.448 1.5 6.75V4.5Z" clip-rule="evenodd"/></svg>
            </a>
          </div>
          <div class="search-shell">
            <div class="mode-tabs" role="tablist">
              <button type="button" class="mode-tab ${state.homeMode === 'vehicle' ? 'active' : ''}" data-mode="vehicle">Vehicles</button>
              <button type="button" class="mode-tab ${state.homeMode === 'house' ? 'active' : ''}" data-mode="house">Properties</button>
            </div>
            <form id="hero-search-form" class="hero-search"></form>
          </div>
        </div>
        <div class="hero-social" aria-label="Social media">
          <a href="https://facebook.com" target="_blank" rel="noopener" aria-label="Facebook" title="Facebook">${icon.facebookMono}</a>
          <a href="https://instagram.com" target="_blank" rel="noopener" aria-label="Instagram" title="Instagram">${icon.instagramMono}</a>
          ${waNum ? `<a href="https://wa.me/${escapeHtml(waNum)}" target="_blank" rel="noopener" aria-label="WhatsApp" title="WhatsApp">${icon.whatsappMono}</a>` : ''}
        </div>
      </section>

      <div class="container ad-slot" id="slot-after-hero"></div>
    </div>

    <section class="section">
      <div class="container">
        <div class="section-head shops-head">
          <h2>Featured Rentals</h2>
          <div class="shops-mode-tabs" role="tablist" aria-label="Featured rentals category">
            <button type="button" class="shops-mode-tab ${state.homeMode === 'vehicle' ? 'active' : ''}" data-shop-mode="vehicle">Vehicles</button>
            <button type="button" class="shops-mode-tab ${state.homeMode === 'house' ? 'active' : ''}" data-shop-mode="house">Properties</button>
          </div>
          <a href="/listings?category=${state.homeMode}" data-link class="link-more" id="home-shops-link">All listings</a>
        </div>
        <div class="shops-grid" id="home-shops-grid">${spinnerHtml('Loading rentals...')}</div>
        <div class="shops-dots" id="home-shops-dots" aria-label="Featured rentals pages"></div>
      </div>
    </section>

    <div class="container ad-slot" id="slot-after-featured-shops"></div>

    <section class="section section-soft">
      <div class="l-edge">
        <div class="l-frame">
          <div class="l-top">
            <div class="l-tabs" role="tablist" aria-label="Featured category">
              <button type="button" class="l-tab ${state.homeMode === 'vehicle' ? 'active' : ''}" data-inline-mode="vehicle">Vehicles</button>
              <button type="button" class="l-tab ${state.homeMode === 'house' ? 'active' : ''}" data-inline-mode="house">Properties</button>
            </div>
            <div class="l-top-meta">
              <span class="l-heading" id="home-featured-title">Featured Vehicles</span>
              <a href="/listings?category=${state.homeMode}&featured=1" data-link class="link-more" id="home-featured-link">View all</a>
            </div>
          </div>
          <div class="l-body">
            <aside class="l-side" id="home-subcat-rail" aria-label="Subcategories"></aside>
            <div class="l-content">
              <div class="listings-grid l-grid" id="home-featured-grid"></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <div class="container ad-slot" id="slot-after-featured-listings"></div>

    <section class="section">
      <div class="l-edge">
        <div class="l-frame">
          <div class="l-top">
            <div class="l-tabs" role="tablist" aria-label="New category">
              <button type="button" class="l-tab ${state.homeMode === 'vehicle' ? 'active' : ''}" data-new-mode="vehicle">Vehicles</button>
              <button type="button" class="l-tab ${state.homeMode === 'house' ? 'active' : ''}" data-new-mode="house">Properties</button>
            </div>
            <div class="l-top-meta">
              <span class="l-heading" id="home-new-title">New Vehicles</span>
              <a href="/listings?category=${state.homeMode}" data-link class="link-more" id="home-new-link">View all</a>
            </div>
          </div>
          <div class="l-body">
            <aside class="l-side" id="home-new-subcat-rail" aria-label="New subcategories"></aside>
            <div class="l-content">
              <div class="listings-grid l-grid" id="home-new-grid"></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="section section-soft">
      <div class="container">
        <div class="section-head">
          <h2>Map</h2>
          <a href="/map" data-link class="link-more">Full map</a>
        </div>
        <div class="map-split">
          <div class="area-list">
            ${areas
              .map(
                (a) => `
              <a href="/map?area_id=${a.id}" data-link class="area-row">
                <span class="area-name">${escapeHtml(a.name)}</span>
                <span class="area-count">${a.listing_count || 0}</span>
              </a>
            `
              )
              .join('')}
          </div>
          <div class="home-map" id="home-map-preview"></div>
        </div>
      </div>
    </section>
  `;

  function renderSearchFields(mode) {
    const form = document.getElementById('hero-search-form');
    if (!form) return;
    const areaOpts = areas.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('');

    if (mode === 'vehicle') {
      form.innerHTML = `
        <input name="q" type="text" placeholder="Search car, van, bike..." />
        <select name="type">
          <option value="">Type</option>
          <option value="Car">Car</option>
          <option value="Van">Van</option>
          <option value="SUV">SUV</option>
          <option value="Three-Wheeler">Three-Wheeler</option>
          <option value="Motorbike">Motorbike</option>
          <option value="Lorry">Lorry</option>
        </select>
        <select name="area_id">
          <option value="">Area</option>
          ${areaOpts}
        </select>
        <button type="submit" class="btn btn-yellow">Search</button>
      `;
    } else {
      form.innerHTML = `
        <input name="q" type="text" placeholder="Search house, room, annex..." />
        <select name="type">
          <option value="">Type</option>
          <option value="House">House</option>
          <option value="Annex">Annex</option>
          <option value="Upstairs Unit">Upstairs</option>
          <option value="Room">Room</option>
          <option value="Commercial">Commercial</option>
        </select>
        <select name="area_id">
          <option value="">Area</option>
          ${areaOpts}
        </select>
        <button type="submit" class="btn btn-yellow">Search</button>
      `;
    }

    form.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const p = new URLSearchParams();
      p.set('category', state.homeMode);
      for (const [k, v] of fd.entries()) {
        if (String(v).trim()) p.set(k, String(v).trim());
      }
      navigate(`/listings?${p.toString()}`);
    };
  }

  const SUBCATS = {
    vehicle: ['All', 'Car', 'Van', 'SUV', 'Three-Wheeler', 'Motorbike', 'Lorry'],
    house: ['All', 'House', 'Annex', 'Upstairs Unit', 'Room', 'Commercial'],
  };

  function createLSection({ modeAttr, titleElId, linkElId, railElId, gridElId, featured }) {
    let mode = state.homeMode;
    let subType = 'All';
    let items = [];

    function renderRail() {
      const rail = document.getElementById(railElId);
      if (!rail) return;
      const list = SUBCATS[mode] || SUBCATS.vehicle;
      const key = mode === 'vehicle' ? 'vehicleType' : 'propertyType';
      rail.innerHTML = list
        .map((name) => {
          const count =
            name === 'All'
              ? items.length
              : items.filter((item) => (item.details?.[key] || '') === name).length;
          return `
            <button type="button" class="l-cat ${subType === name ? 'active' : ''}" data-subcat="${escapeHtml(name)}">
              <span>${escapeHtml(name)}</span>
              <span class="l-cat-count">${count}</span>
            </button>
          `;
        })
        .join('');
      rail.querySelectorAll('[data-subcat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          subType = btn.dataset.subcat;
          renderRail();
          renderGrid();
        });
      });
    }

    function renderGrid() {
      const grid = document.getElementById(gridElId);
      if (!grid) return;
      const key = mode === 'vehicle' ? 'vehicleType' : 'propertyType';
      const shown =
        subType === 'All' ? items : items.filter((item) => (item.details?.[key] || '') === subType);
      grid.innerHTML =
        shown.map(renderListingCard).join('') ||
        `<div class="empty-state" style="grid-column:1/-1">No ${featured ? 'featured ' : ''}${escapeHtml(subType === 'All' ? (mode === 'house' ? 'properties' : 'vehicles') : subType)} yet.</div>`;
    }

    async function load(nextMode) {
      mode = nextMode === 'house' ? 'house' : 'vehicle';
      subType = 'All';
      const isVeh = mode === 'vehicle';
      document.getElementById(titleElId).textContent = featured
        ? isVeh ? 'Featured Vehicles' : 'Featured Properties'
        : isVeh ? 'New Vehicles' : 'New Properties';
      document.getElementById(linkElId).setAttribute(
        'href',
        featured ? `/listings?category=${mode}&featured=1` : `/listings?category=${mode}`
      );
      document.querySelectorAll(`[${modeAttr}]`).forEach((b) => {
        b.classList.toggle('active', b.getAttribute(modeAttr) === mode);
      });
      const frame = document.getElementById(railElId)?.closest('.l-frame');
      if (frame) frame.classList.toggle('mode-house', mode === 'house');

      const grid = document.getElementById(gridElId);
      if (grid) grid.innerHTML = spinnerHtml('Loading...');
      try {
        const url = featured
          ? `/api/listings?category=${mode}&featured=1&limit=500`
          : `/api/listings?category=${mode}&sort=newest&limit=500`;
        const res = await apiRequest(url);
        items = res.listings || [];
        renderRail();
        renderGrid();
      } catch (err) {
        if (grid) grid.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    }

    document.querySelectorAll(`[${modeAttr}]`).forEach((b) => {
      b.addEventListener('click', () => load(b.getAttribute(modeAttr)));
    });

    return { load };
  }

  const featuredSec = createLSection({
    modeAttr: 'data-inline-mode',
    titleElId: 'home-featured-title',
    linkElId: 'home-featured-link',
    railElId: 'home-subcat-rail',
    gridElId: 'home-featured-grid',
    featured: true,
  });

  const newSec = createLSection({
    modeAttr: 'data-new-mode',
    titleElId: 'home-new-title',
    linkElId: 'home-new-link',
    railElId: 'home-new-subcat-rail',
    gridElId: 'home-new-grid',
    featured: false,
  });

  let stopShopsAuto = null;
  let allShopsCache = [];

  function renderFeaturedShops(filterMode) {
    if (stopShopsAuto) {
      stopShopsAuto();
      stopShopsAuto = null;
    }
    const mode = filterMode === 'house' ? 'house' : 'vehicle';
    root.querySelectorAll('[data-shop-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.shopMode === mode);
    });
    const shopsLink = document.getElementById('home-shops-link');
    if (shopsLink) shopsLink.setAttribute('href', `/listings?category=${mode}`);

    const shopsGrid = document.getElementById('home-shops-grid');
    const shopsDots = document.getElementById('home-shops-dots');
    if (!shopsGrid) return;

    const filtered = allShopsCache.filter((s) => {
      const t = s.account_type || 'both';
      if (t === mode) return true;
      if (t === 'both') return mode === 'vehicle' ? s.vehicle_count > 0 : s.house_count > 0;
      return false;
    });

    if (!filtered.length) {
      shopsGrid.innerHTML = `<p class="muted">No featured ${mode === 'house' ? 'property' : 'vehicle'} rentals yet.</p>`;
      if (shopsDots) shopsDots.innerHTML = '';
      return;
    }

    const pageSize = 4;
    const pages = [];
    for (let i = 0; i < filtered.length; i += pageSize) {
      pages.push(filtered.slice(i, i + pageSize));
    }
    shopsGrid.innerHTML = pages
      .map((group) => `<div class="shops-page">${group.map(renderShopCard).join('')}</div>`)
      .join('');
    shopsGrid.scrollLeft = 0;

    if (shopsDots) {
      if (pages.length <= 1) {
        shopsDots.innerHTML = '';
        return;
      }
      let currentPage = 0;
      let autoTimer = null;
      let resumeTimer = null;
      shopsDots.innerHTML = pages
        .map(
          (_, idx) =>
            `<button type="button" class="shops-dot ${idx === 0 ? 'active' : ''}" data-shop-page="${idx}" aria-label="Rentals page ${idx + 1}"></button>`
        )
        .join('');

      const setActiveDot = (idx) => {
        currentPage = idx;
        shopsDots.querySelectorAll('.shops-dot').forEach((d, i) => {
          d.classList.toggle('active', i === idx);
        });
      };

      const goToPage = (idx) => {
        const w = shopsGrid.clientWidth || 1;
        shopsGrid.scrollTo({ left: idx * w, behavior: 'smooth' });
        setActiveDot(idx);
      };

      const stopAuto = () => {
        if (autoTimer) {
          clearInterval(autoTimer);
          autoTimer = null;
        }
        if (resumeTimer) {
          clearTimeout(resumeTimer);
          resumeTimer = null;
        }
      };
      stopShopsAuto = stopAuto;

      const startAuto = () => {
        stopAuto();
        autoTimer = setInterval(() => {
          if (!document.body.contains(shopsGrid)) {
            stopAuto();
            return;
          }
          if (window.innerWidth > 720) return;
          const next = (currentPage + 1) % pages.length;
          goToPage(next);
        }, 3800);
      };

      const pauseAndResume = () => {
        stopAuto();
        resumeTimer = setTimeout(() => {
          if (document.body.contains(shopsGrid)) startAuto();
        }, 4200);
      };

      shopsDots.querySelectorAll('.shops-dot').forEach((dot) => {
        dot.addEventListener('click', () => {
          goToPage(Number(dot.dataset.shopPage));
          pauseAndResume();
        });
      });

      let scrollSync = null;
      shopsGrid.addEventListener(
        'scroll',
        () => {
          if (window.innerWidth > 720) return;
          clearTimeout(scrollSync);
          scrollSync = setTimeout(() => {
            const w = shopsGrid.clientWidth || 1;
            const idx = Math.max(0, Math.min(pages.length - 1, Math.round(shopsGrid.scrollLeft / w)));
            setActiveDot(idx);
          }, 60);
        },
        { passive: true }
      );

      shopsGrid.addEventListener('touchstart', pauseAndResume, { passive: true });
      shopsGrid.addEventListener('pointerdown', pauseAndResume, { passive: true });
      startAuto();
    }
  }

  root.querySelectorAll('[data-shop-mode]').forEach((btn) => {
    btn.addEventListener('click', () => renderFeaturedShops(btn.dataset.shopMode));
  });

  function switchMode(mode) {
    state.homeMode = mode === 'house' ? 'house' : 'vehicle';
    document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.homeMode));
    renderSearchFields(state.homeMode);
    renderFeaturedShops(state.homeMode);
    featuredSec.load(state.homeMode);
    newSec.load(state.homeMode);
  }

  root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => switchMode(b.dataset.mode)));

  renderSearchFields(state.homeMode);

  const [shopsRes, bannersRes, mapRes] = await Promise.all([
    apiRequest('/api/shops?featured=1').catch(() => ({ shops: [] })),
    apiRequest('/api/banners').catch(() => ({ banners: [] })),
    apiRequest('/api/listings/map').catch(() => ({ pins: [] })),
    featuredSec.load(state.homeMode),
    newSec.load(state.homeMode),
  ]);

  allShopsCache = shopsRes.shops || [];
  renderFeaturedShops(state.homeMode);

  const banners = bannersRes.banners || [];
  const slots = {
    'after-hero': 'slot-after-hero',
    'after-featured-shops': 'slot-after-featured-shops',
    'after-featured-listings': 'slot-after-featured-listings',
  };
  for (const [slot, id] of Object.entries(slots)) {
    const list = banners.filter((x) => x.slot === slot);
    const el = document.getElementById(id);
    if (el && list.length) {
      el.innerHTML = `<div class="ad-grid ${list.length >= 2 ? 'ad-grid-2' : ''}">${list.map(renderAdBanner).join('')}</div>`;
    }
  }

  const mapBox = document.getElementById('home-map-preview');
  const pins = mapRes.pins || [];
  if (window.L && mapBox) {
    const lat = Number(settings.map_default_lat || 7.126);
    const lng = Number(settings.map_default_lng || 80.082);
    const zoom = Number(settings.map_default_zoom || 13);
    const map = L.map(mapBox, { scrollWheelZoom: false }).setView([lat, lng], zoom);
    addTileLayer(map);
    const bounds = [];
    pins.forEach((p) => {
      L.marker([p.lat, p.lng], { icon: createPinIcon(p.category, p.price) })
        .addTo(map)
        .bindPopup(buildPinPopupHtml(p), { maxWidth: 260, minWidth: 240, offset: [0, -2] });
      bounds.push([p.lat, p.lng]);
    });
    if (bounds.length) map.fitBounds(bounds, { padding: [26, 26], maxZoom: 14 });
    setTimeout(() => map.invalidateSize(), 150);
  }
}
