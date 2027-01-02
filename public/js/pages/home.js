import { getCachedApi, peekApiCache, escapeHtml, formatPrice, formatUnit, icon, spinnerHtml, isPhoneView, PHONE_MEDIA } from '../api.js';
import { state, navigate } from '../state.js';
import { renderListingCard, renderShopCard, renderAdBanner } from '../components/cards.js';
import { createPinIcon, buildPinPopupHtml, buildGroupPopupHtml, groupMapPins, addTileLayer } from '../components/mapHelper.js';

export async function renderHome(root) {
  const settings = state.settings;
  const areas = state.locations.areas || [];
  const waNum = (settings.contact_phone || '+94 77 412 8900').replace(/[^0-9]/g, '');
  const safeHeroUrl = (raw) => {
    const s = String(raw || '').trim();
    return s && (/^https?:\/\//i.test(s) || (s.startsWith('/') && !s.startsWith('//')))
      ? s.replace(/['"\\()]/g, '')
      : '';
  };
  const normalizeSlide = (raw) => {
    if (typeof raw === 'string') {
      const url = safeHeroUrl(raw);
      return url ? { url, line1: '', line2: '', line3: '', show_text: null, theme: '' } : null;
    }
    if (raw && typeof raw === 'object') {
      const url = safeHeroUrl(raw.url);
      if (!url) return null;
      return {
        url,
        line1: String(raw.line1 || '').trim(),
        line2: String(raw.line2 || '').trim(),
        line3: String(raw.line3 || '').trim(),
        show_text: raw.show_text === true ? true : raw.show_text === false ? false : null,
        theme: raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : '',
      };
    }
    return null;
  };
  const getHeroSlides = (variant, fallbackUrl) => {
    let arr = [];
    const rawArr = settings[`hero_${variant}_images`];
    if (rawArr) {
      try {
        const parsed = JSON.parse(rawArr);
        if (Array.isArray(parsed)) arr = parsed.map(normalizeSlide).filter(Boolean);
      } catch {
        arr = [];
      }
    }
    if (!arr.length) {
      const single = normalizeSlide(settings[`hero_${variant}_image`]);
      if (single) arr = [single];
    }
    return arr.length ? arr : [normalizeSlide(fallbackUrl)];
  };

  const desktopSlides = getHeroSlides('desktop', '/images/hero-banner.jpg');
  const mobileSlides = getHeroSlides('mobile', '/images/hero-mobile-banner.jpg?v=14');
  const defaultShowText = settings.hero_show_overlay_text !== '0';
  const defaultLine1 = String(settings.hero_text_line1 ?? '').trim() || 'RENT VEHICLES';
  const defaultLine2 = String(settings.hero_text_line2 ?? '').trim() || '& PROPERTIES';
  const defaultLine3 = String(settings.hero_text_line3 ?? '').trim() || 'IN THIHARIYA & NEARBY';
  const defaultMobTheme = settings.hero_mobile_text_theme === 'light' ? 'light' : 'dark';
  const defaultDeskTheme = settings.hero_desktop_text_theme === 'dark' ? 'dark' : 'light';
  const hasCustomMob = Boolean(settings.hero_mobile_image || settings.hero_mobile_images);

  const resolveCopy = (slide, variant) => {
    const defTheme = variant === 'mobile' ? defaultMobTheme : defaultDeskTheme;
    return {
      line1: slide?.line1 || defaultLine1,
      line2: slide?.line2 || defaultLine2,
      line3: slide?.line3 || defaultLine3,
      showText: slide?.show_text === null || slide?.show_text === undefined ? defaultShowText : Boolean(slide.show_text),
      theme: slide?.theme === 'dark' || slide?.theme === 'light' ? slide.theme : defTheme,
    };
  };

  const firstDesk = resolveCopy(desktopSlides[0], 'desktop');
  const firstMob = resolveCopy(mobileSlides[0], 'mobile');

  const renderOverlayInner = (copy) => `
    <span class="hero-ov-line">${escapeHtml(copy.line1)}</span>
    <span class="hero-ov-line">${escapeHtml(copy.line2)}</span>
    <span class="hero-ov-sub">${escapeHtml(copy.line3)}</span>
    <span class="hero-ov-bar" aria-hidden="true"></span>
  `;

  const renderSliderTrack = (slides, cls, id, variant) => `
    <div class="hero-bg-slider ${cls}" id="${id}" aria-hidden="true">
      <div class="hero-bg-track">
        ${slides
          .map((slide) => {
            if (variant !== 'mobile') {
              return `<div class="hero-bg-slide"><img src="${escapeHtml(slide.url)}" alt="" decoding="async" /></div>`;
            }
            const c = resolveCopy(slide, 'mobile');
            return `<div class="hero-bg-slide is-mob-theme-${c.theme}">
              <img src="${escapeHtml(slide.url)}" alt="" decoding="async" />
              ${
                c.showText
                  ? `<div class="hero-overlay-copy hero-mob-slide-copy">${renderOverlayInner(c)}</div>`
                  : ''
              }
            </div>`;
          })
          .join('')}
      </div>
    </div>
    ${
      slides.length > 1
        ? `<div class="hero-bg-dots ${cls}-dots" id="${id}-dots" aria-label="Hero slides">
             ${slides.map((_, i) => `<button type="button" class="hero-bg-dot${i === 0 ? ' active' : ''}" data-hidx="${i}" aria-label="Slide ${i + 1}"></button>`).join('')}
           </div>`
        : ''
    }
  `;

  const mobileInit = isPhoneView();
  const adCircle = (extraCls = '') =>
    `<div class="ad-banner ad-banner-loading${extraCls ? ` ${extraCls}` : ''}" role="status" aria-label="Loading banner"><span class="spinner" aria-hidden="true"></span></div>`;
  const initSideHtml = mobileInit ? '' : `<div class="hero-side-grid">${adCircle('ad-banner-side')}${adCircle('ad-banner-side')}</div>`;
  const initAfterHeroHtml = mobileInit
    ? `<div class="ad-grid">${adCircle()}${adCircle()}${adCircle()}</div>`
    : `<div class="ad-grid ad-grid-3">${adCircle()}${adCircle()}${adCircle()}</div>`;
  const initShopsPromoHtml = `<div class="ad-grid">${adCircle()}</div>`;
  const initFeatAdsHtml = mobileInit
    ? `<div class="ad-grid">${adCircle()}${adCircle()}</div>`
    : `<div class="ad-grid ad-grid-3">${adCircle()}${adCircle()}${adCircle()}</div>`;

  root.innerHTML = `
    <div class="fold-screen">
      <section class="hero">
        <div class="container hero-inner">
          <div class="hero-main hero-desk-${firstDesk.theme}" id="hero-desk-main">
            ${renderSliderTrack(desktopSlides, 'hero-desk-slider', 'hero-desk-slider', 'desktop')}
            <h1 id="hero-desk-overlay" class="hero-title hero-overlay-copy hero-desk-only-copy${firstDesk.showText ? '' : ' is-copy-hidden'}">
              ${renderOverlayInner(firstDesk)}
            </h1>
            <div class="hero-photo-box hero-mob-${firstMob.theme}${hasCustomMob ? ' has-custom-bg' : ''}">
              ${renderSliderTrack(mobileSlides, 'hero-mob-slider', 'hero-mob-slider', 'mobile')}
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
            <div class="hero-social" aria-label="Social media">
              <a href="https://facebook.com" target="_blank" rel="noopener" aria-label="Facebook" title="Facebook">${icon.facebookMono}</a>
              <a href="https://instagram.com" target="_blank" rel="noopener" aria-label="Instagram" title="Instagram">${icon.instagramMono}</a>
              ${waNum ? `<a href="https://wa.me/${escapeHtml(waNum)}" target="_blank" rel="noopener" aria-label="WhatsApp" title="WhatsApp">${icon.whatsappMono}</a>` : ''}
            </div>
          </div>
          <aside class="hero-side-ads" id="slot-hero-side" aria-label="Hero promotions">${initSideHtml}</aside>
        </div>
      </section>

      <div class="container ad-slot" id="slot-after-hero">${initAfterHeroHtml}</div>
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

    <div class="container ad-slot" id="slot-after-featured-shops">${initShopsPromoHtml}</div>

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

    <div class="container ad-slot" id="slot-after-featured-listings">${initFeatAdsHtml}</div>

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

  let allListingsCache = null;
  let catalogComplete = true;
  let catalogPromise = null;

  function createLSection({ modeAttr, titleElId, linkElId, railElId, gridElId, featured }) {
    let mode = state.homeMode;
    let subType = 'All';
    let items = [];
    let loadSeq = 0;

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

    function applyHeader(nextMode) {
      mode = nextMode === 'house' ? 'house' : 'vehicle';
      subType = 'All';
      const isVeh = mode === 'vehicle';
      const titleEl = document.getElementById(titleElId);
      const linkEl = document.getElementById(linkElId);
      if (titleEl) {
        titleEl.textContent = featured
          ? isVeh ? 'Featured Vehicles' : 'Featured Properties'
          : isVeh ? 'New Vehicles' : 'New Properties';
      }
      if (linkEl) {
        linkEl.setAttribute(
          'href',
          featured ? `/listings?category=${mode}&featured=1` : `/listings?category=${mode}`
        );
      }
      document.querySelectorAll(`[${modeAttr}]`).forEach((b) => {
        b.classList.toggle('active', b.getAttribute(modeAttr) === mode);
      });
      const frame = document.getElementById(railElId)?.closest('.l-frame');
      if (frame) frame.classList.toggle('mode-house', mode === 'house');
    }

    function filterFromCache(nextMode) {
      if (!allListingsCache) return [];
      return allListingsCache.filter(
        (item) => item.category === nextMode && (!featured || Boolean(item.is_featured))
      );
    }

    async function load(nextMode) {
      const seq = ++loadSeq;
      applyHeader(nextMode);
      if (allListingsCache && catalogComplete) {
        items = filterFromCache(mode);
        renderRail();
        renderGrid();
        return;
      }

      if (!allListingsCache && catalogPromise) {
        const grid = document.getElementById(gridElId);
        if (grid && !items.length) grid.innerHTML = spinnerHtml('Loading...');
        await catalogPromise;
        if (seq !== loadSeq) return;
        if (allListingsCache && catalogComplete) {
          items = filterFromCache(mode);
          renderRail();
          renderGrid();
          return;
        }
      }

      const url = featured
        ? `/api/listings?category=${mode}&featured=1&limit=200`
        : `/api/listings?category=${mode}&sort=newest&limit=200`;
      const cached = peekApiCache(url);
      if (cached) {
        items = cached.listings || [];
        renderRail();
        renderGrid();
        return;
      }

      const grid = document.getElementById(gridElId);
      if (grid && !items.length) grid.innerHTML = spinnerHtml('Loading...');
      else if (grid) grid.style.opacity = '0.55';
      try {
        const res = await getCachedApi(url, 25_000);
        if (seq !== loadSeq) return;
        items = res.listings || [];
        if (grid) grid.style.opacity = '';
        renderRail();
        renderGrid();
      } catch (err) {
        if (seq !== loadSeq) return;
        if (grid) {
          grid.style.opacity = '';
          grid.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
        }
      }
    }

    document.querySelectorAll(`[${modeAttr}]`).forEach((b) => {
      b.addEventListener('click', () => load(b.getAttribute(modeAttr)));
    });

    return { load, applyHeader };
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
  let currentShopMode = state.homeMode;

  function renderFeaturedShops(filterMode) {
    if (stopShopsAuto) {
      stopShopsAuto();
      stopShopsAuto = null;
    }
    const mode = filterMode === 'house' ? 'house' : 'vehicle';
    currentShopMode = mode;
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

    const pageSize = isPhoneView() ? 4 : 9;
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
      const reduceShopMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let currentPage = 0;
      let autoTimer = null;
      let resumeTimer = null;
      let hovered = false;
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
        shopsGrid.scrollTo({ left: idx * w, behavior: reduceShopMotion ? 'auto' : 'smooth' });
        setActiveDot(idx);
      };

      const onEnter = () => { hovered = true; };
      const onLeave = () => { hovered = false; };

      const stopAuto = () => {
        if (autoTimer) {
          clearInterval(autoTimer);
          autoTimer = null;
        }
        if (resumeTimer) {
          clearTimeout(resumeTimer);
          resumeTimer = null;
        }
        shopsGrid.removeEventListener('mouseenter', onEnter);
        shopsGrid.removeEventListener('mouseleave', onLeave);
      };
      stopShopsAuto = stopAuto;

      const startAuto = () => {
        if (autoTimer) clearInterval(autoTimer);
        if (reduceShopMotion) return;
        autoTimer = setInterval(() => {
          if (!document.body.contains(shopsGrid)) {
            stopAuto();
            return;
          }
          if (hovered) return;
          const next = (currentPage + 1) % pages.length;
          goToPage(next);
        }, 4200);
      };

      const pauseAndResume = () => {
        if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
        if (resumeTimer) clearTimeout(resumeTimer);
        resumeTimer = setTimeout(() => {
          if (document.body.contains(shopsGrid)) startAuto();
        }, 4800);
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
          clearTimeout(scrollSync);
          scrollSync = setTimeout(() => {
            const w = shopsGrid.clientWidth || 1;
            const idx = Math.max(0, Math.min(pages.length - 1, Math.round(shopsGrid.scrollLeft / w)));
            setActiveDot(idx);
          }, 60);
        },
        { passive: true }
      );

      shopsGrid.addEventListener('mouseenter', onEnter);
      shopsGrid.addEventListener('mouseleave', onLeave);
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

  const reduceMotionGlobal = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const initHeroBgSlider = (id, count, onChange = null) => {
    if (count <= 1) return;
    const slider = document.getElementById(id);
    const track = slider?.querySelector('.hero-bg-track');
    const dotsWrap = document.getElementById(`${id}-dots`);
    if (!slider || !track) return;
    let idx = 0;
    let timer = null;
    let resumeTimer = null;
    let touchStartX = null;

    const go = (next) => {
      idx = ((next % count) + count) % count;
      track.style.transform = `translate3d(-${idx * 100}%, 0, 0)`;
      dotsWrap?.querySelectorAll('.hero-bg-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
      if (onChange) onChange(idx);
    };
    const stop = () => {
      if (timer) { clearInterval(timer); timer = null; }
      if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
    };
    const start = () => {
      stop();
      if (reduceMotionGlobal) return;
      timer = setInterval(() => {
        if (!slider.isConnected) { stop(); return; }
        go(idx + 1);
      }, 4200);
    };
    const pause = () => {
      stop();
      resumeTimer = setTimeout(() => { if (slider.isConnected) start(); }, 4800);
    };

    dotsWrap?.querySelectorAll('.hero-bg-dot').forEach((dot) => {
      dot.addEventListener('click', () => { go(Number(dot.dataset.hidx)); pause(); });
    });
    const touchTarget = slider.parentElement || slider;
    touchTarget.addEventListener('touchstart', (e) => {
      touchStartX = e.touches?.[0]?.clientX ?? null;
    }, { passive: true });
    touchTarget.addEventListener('touchend', (e) => {
      if (touchStartX === null) return;
      const dx = (e.changedTouches?.[0]?.clientX ?? touchStartX) - touchStartX;
      touchStartX = null;
      if (Math.abs(dx) > 40) {
        go(idx + (dx < 0 ? 1 : -1));
        pause();
      }
    }, { passive: true });
    start();
  };

  initHeroBgSlider('hero-desk-slider', desktopSlides.length, (nextIdx) => {
    const deskMain = document.getElementById('hero-desk-main');
    const deskOverlay = document.getElementById('hero-desk-overlay');
    const copy = resolveCopy(desktopSlides[nextIdx], 'desktop');
    if (deskMain) {
      deskMain.classList.toggle('hero-desk-dark', copy.theme === 'dark');
      deskMain.classList.toggle('hero-desk-light', copy.theme !== 'dark');
    }
    if (deskOverlay) {
      deskOverlay.style.opacity = '0';
      setTimeout(() => {
        if (!deskOverlay.isConnected) return;
        deskOverlay.classList.toggle('is-copy-hidden', !copy.showText);
        deskOverlay.innerHTML = renderOverlayInner(copy);
        deskOverlay.style.opacity = '';
      }, 150);
    }
  });
  initHeroBgSlider('hero-mob-slider', mobileSlides.length);

  renderSearchFields(state.homeMode);
  featuredSec.applyHeader(state.homeMode);
  newSec.applyHeader(state.homeMode);

  // If already cached (e.g. navigating back to Home), paint instantly with zero spinner
  const cachedAll = peekApiCache('/api/listings?limit=200');
  if (cachedAll) {
    allListingsCache = cachedAll.listings || [];
    catalogComplete = allListingsCache.length < 200;
    featuredSec.load(state.homeMode);
    newSec.load(state.homeMode);
  }
  const cachedShops = peekApiCache('/api/shops?featured=1');
  if (cachedShops) {
    allShopsCache = cachedShops.shops || [];
    renderFeaturedShops(state.homeMode);
  }

  catalogPromise = getCachedApi('/api/listings?limit=200', 25_000)
    .then((res) => {
      allListingsCache = res?.listings || [];
      catalogComplete = allListingsCache.length < 200;
      return res;
    })
    .catch(() => null);
  const [shopsRes, bannersRes, mapRes, listingsRes] = await Promise.all([
    getCachedApi('/api/shops?featured=1', 25_000).catch(() => ({ shops: [] })),
    getCachedApi('/api/banners', 30_000).catch(() => ({ banners: [] })),
    getCachedApi('/api/listings/map', 25_000).catch(() => ({ pins: [] })),
    catalogPromise,
  ]);
  catalogPromise = null;

  if (listingsRes) {
    allListingsCache = listingsRes.listings || [];
    catalogComplete = allListingsCache.length < 200;
  } else if (!allListingsCache) {
    allListingsCache = [];
    catalogComplete = false;
  }
  await Promise.all([featuredSec.load(state.homeMode), newSec.load(state.homeMode)]);

  allShopsCache = shopsRes.shops || [];
  renderFeaturedShops(state.homeMode);

  const banners = bannersRes.banners || [];
  const rawHeroSide = banners.filter((x) => x.slot === 'hero-side');
  const rawAfterHero = banners.filter((x) => x.slot === 'after-hero');
  const sideEl = document.getElementById('slot-hero-side');
  const afterHeroEl = document.getElementById('slot-after-hero');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let stopHeroAds = null;
  let lastHeroAdsMode = '';

  function bindBannerImageLoaders(scope) {
    if (!scope) return;
    scope.querySelectorAll('.ad-banner-img-wrap').forEach((wrap) => {
      const img = wrap.querySelector('img');
      if (!img) {
        wrap.classList.remove('is-img-loading');
        return;
      }
      const done = () => wrap.classList.remove('is-img-loading');
      if (img.complete) {
        done();
      } else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
  }

  function slideBannerSlot(slotEl, banner, dir = 1) {
    if (!slotEl || !banner) return;
    const track = slotEl.querySelector('.ad-swipe-track');
    if (!track) return;
    if (reduceMotion) {
      track.innerHTML = renderAdBanner(banner);
      bindBannerImageLoaders(track);
      return;
    }
    const oldSlide = track.firstElementChild;
    const temp = document.createElement('div');
    temp.innerHTML = renderAdBanner(banner).trim();
    const newSlide = temp.firstElementChild;
    if (!newSlide) return;
    bindBannerImageLoaders(temp);

    track.style.transition = 'none';
    if (dir >= 0) {
      track.appendChild(newSlide);
      track.style.transform = 'translate3d(0%, 0, 0)';
      track.style.width = '200%';
      void track.offsetWidth;
      track.style.transition = 'transform 0.48s cubic-bezier(0.22, 1, 0.36, 1)';
      track.style.transform = 'translate3d(-50%, 0, 0)';
    } else {
      track.insertBefore(newSlide, oldSlide || null);
      track.style.width = '200%';
      track.style.transform = 'translate3d(-50%, 0, 0)';
      void track.offsetWidth;
      track.style.transition = 'transform 0.48s cubic-bezier(0.22, 1, 0.36, 1)';
      track.style.transform = 'translate3d(0%, 0, 0)';
    }

    let cleaned = false;
    const finish = () => {
      if (cleaned) return;
      cleaned = true;
      track.removeEventListener('transitionend', finish);
      track.style.transition = 'none';
      track.style.width = '100%';
      track.style.transform = 'translate3d(0%, 0, 0)';
      track.innerHTML = '';
      track.appendChild(newSlide);
    };
    track.addEventListener('transitionend', finish);
    setTimeout(finish, 540);
  }

  function mountHeroBanners() {
    if (stopHeroAds) {
      stopHeroAds();
      stopHeroAds = null;
    }
    if (!afterHeroEl || !afterHeroEl.isConnected) return;
    const mobileMode = isPhoneView();
    lastHeroAdsMode = mobileMode ? 'mobile' : 'desktop';

    if (mobileMode) {
      if (sideEl) sideEl.innerHTML = '';
      const mobilePool = [...rawAfterHero, ...rawHeroSide];
      if (!mobilePool.length) {
        afterHeroEl.innerHTML = '';
        return;
      }
      const pageSize = 3;
      const pages = [];
      for (let i = 0; i < mobilePool.length; i += pageSize) {
        pages.push(mobilePool.slice(i, i + pageSize));
      }
      afterHeroEl.innerHTML = `
        <div class="ad-mob-carousel" id="hero-mob-carousel">
          ${pages.map((group) => `<div class="ad-mob-page">${group.map(renderAdBanner).join('')}</div>`).join('')}
        </div>
        ${
          pages.length > 1
            ? `<div class="ad-dots" id="hero-mob-dots" aria-label="Banner pages">
                 ${pages.map((_, idx) => `<button type="button" class="ad-dot ${idx === 0 ? 'active' : ''}" data-ad-page="${idx}" aria-label="Banners page ${idx + 1}"></button>`).join('')}
               </div>`
            : ''
        }
      `;
      if (pages.length <= 1) return;
      const track = document.getElementById('hero-mob-carousel');
      const dotsWrap = document.getElementById('hero-mob-dots');
      let currentPage = 0;
      let autoTimer = null;
      let resumeTimer = null;
      let scrollSync = null;

      const setDot = (idx) => {
        currentPage = idx;
        dotsWrap?.querySelectorAll('.ad-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
      };
      const goPage = (idx) => {
        if (!track) return;
        track.scrollTo({ left: idx * (track.clientWidth || 1), behavior: reduceMotion ? 'auto' : 'smooth' });
        setDot(idx);
      };
      const stopTimers = () => {
        if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
        if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
      };
      const startAuto = () => {
        stopTimers();
        if (reduceMotion) return;
        autoTimer = setInterval(() => {
          if (!track || !track.isConnected) { stopTimers(); return; }
          goPage((currentPage + 1) % pages.length);
        }, 4500);
      };
      const pauseAndResume = () => {
        stopTimers();
        resumeTimer = setTimeout(() => { if (track?.isConnected) startAuto(); }, 4800);
      };
      dotsWrap?.querySelectorAll('.ad-dot').forEach((dot) => {
        dot.addEventListener('click', () => { goPage(Number(dot.dataset.adPage)); pauseAndResume(); });
      });
      track?.addEventListener('scroll', () => {
        clearTimeout(scrollSync);
        scrollSync = setTimeout(() => {
          const w = track.clientWidth || 1;
          setDot(Math.max(0, Math.min(pages.length - 1, Math.round(track.scrollLeft / w))));
        }, 60);
      }, { passive: true });
      track?.addEventListener('touchstart', pauseAndResume, { passive: true });
      track?.addEventListener('pointerdown', pauseAndResume, { passive: true });
      startAuto();
      stopHeroAds = () => { stopTimers(); clearTimeout(scrollSync); };
      return;
    }

    // Desktop / Tablet Landscape: 2 fixed left-bottom banners + 3 right-most slots (auto-swipe if > 5 total)
    const fixedBottom = rawAfterHero.slice(0, 2);
    const baseRight = [rawHeroSide[0], rawHeroSide[1], rawAfterHero[2]].filter(Boolean);
    const extras = [...rawHeroSide.slice(2), ...rawAfterHero.slice(3)];
    const rightPool = [...baseRight, ...extras];
    const canSwipe = rightPool.length > 3;

    const rSlotHtml = (idx) => {
      const b = rightPool[idx];
      if (!b) return '';
      if (!canSwipe) return renderAdBanner(b);
      return `<div class="ad-swipe-slot" data-rslot="${idx}"><div class="ad-swipe-track">${renderAdBanner(b)}</div></div>`;
    };

    if (sideEl) {
      const sideHtml = [rSlotHtml(0), rSlotHtml(1)].filter(Boolean).join('');
      sideEl.innerHTML = sideHtml ? `<div class="hero-side-grid">${sideHtml}</div>` : '';
    }

    const bottomItems = [
      ...fixedBottom.map(renderAdBanner),
      rightPool[2] ? rSlotHtml(2) : '',
    ].filter(Boolean);
    if (bottomItems.length) {
      const gridCls = bottomItems.length >= 3 ? 'ad-grid-3' : bottomItems.length >= 2 ? 'ad-grid-2' : '';
      afterHeroEl.innerHTML = `<div class="ad-grid ${gridCls}">${bottomItems.join('')}</div>`;
    } else {
      afterHeroEl.innerHTML = '';
    }

    if (!canSwipe) return;

    const slotEls = [0, 1, 2]
      .map((i) => root.querySelector(`[data-rslot="${i}"]`))
      .filter(Boolean);
    const bottomRightSlot = slotEls[2];
    let offset = 0;
    let paused = false;
    let timer = null;
    const stepTimers = [];

    if (bottomRightSlot) {
      const dots = document.createElement('div');
      dots.className = 'ad-swipe-dots';
      dots.setAttribute('aria-label', 'Rotate hero banners');
      dots.innerHTML = rightPool
        .map((_, i) => `<button type="button" class="ad-swipe-dot${i === 0 ? ' active' : ''}" data-ridx="${i}" aria-label="Show banner ${i + 1}"></button>`)
        .join('');
      bottomRightSlot.appendChild(dots);
    }

    const updateDots = () => {
      bottomRightSlot?.querySelectorAll('.ad-swipe-dot').forEach((d, i) => {
        d.classList.toggle('active', i === offset);
      });
    };

    const goToOffset = (nextOffset, dir = 1) => {
      offset = ((nextOffset % rightPool.length) + rightPool.length) % rightPool.length;
      updateDots();
      slotEls.forEach((el, sIdx) => {
        const banner = rightPool[(offset + sIdx) % rightPool.length];
        const t = setTimeout(() => {
          if (el.isConnected) slideBannerSlot(el, banner, dir);
        }, reduceMotion ? 0 : sIdx * 90);
        stepTimers.push(t);
      });
    };

    bottomRightSlot?.querySelectorAll('.ad-swipe-dot').forEach((dot) => {
      dot.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const target = Number(dot.dataset.ridx);
        if (target === offset) return;
        goToOffset(target, target > offset ? 1 : -1);
      });
    });

    const startTimer = () => {
      if (timer || reduceMotion) return;
      timer = setInterval(() => {
        if (!afterHeroEl.isConnected) { cleanup(); return; }
        if (paused) return;
        goToOffset(offset + 1, 1);
      }, 4200);
    };

    const onEnter = () => { paused = true; };
    const onLeave = () => { paused = false; };
    slotEls.forEach((el) => {
      el.addEventListener('mouseenter', onEnter);
      el.addEventListener('mouseleave', onLeave);
    });

    const cleanup = () => {
      if (timer) { clearInterval(timer); timer = null; }
      while (stepTimers.length) clearTimeout(stepTimers.pop());
      slotEls.forEach((el) => {
        el.removeEventListener('mouseenter', onEnter);
        el.removeEventListener('mouseleave', onLeave);
      });
    };
    startTimer();
    stopHeroAds = cleanup;
  }

  const featuredBanners = banners.filter((x) => x.slot === 'after-featured-listings');
  const featuredAdsEl = document.getElementById('slot-after-featured-listings');
  let stopFeaturedAds = null;

  function mountFeaturedBanners() {
    if (stopFeaturedAds) {
      stopFeaturedAds();
      stopFeaturedAds = null;
    }
    if (!featuredAdsEl || !featuredAdsEl.isConnected || !featuredBanners.length) {
      if (featuredAdsEl) featuredAdsEl.innerHTML = '';
      return;
    }
    const mobileMode = isPhoneView();

    if (mobileMode) {
      const pageSize = 2;
      const pages = [];
      for (let i = 0; i < featuredBanners.length; i += pageSize) {
        pages.push(featuredBanners.slice(i, i + pageSize));
      }
      featuredAdsEl.innerHTML = `
        <div class="ad-mob-carousel" id="feat-mob-carousel">
          ${pages.map((group) => `<div class="ad-mob-page">${group.map(renderAdBanner).join('')}</div>`).join('')}
        </div>
        ${
          pages.length > 1
            ? `<div class="ad-dots" id="feat-mob-dots" aria-label="Sponsored banner pages">
                 ${pages.map((_, idx) => `<button type="button" class="ad-dot ${idx === 0 ? 'active' : ''}" data-fad-page="${idx}" aria-label="Banners page ${idx + 1}"></button>`).join('')}
               </div>`
            : ''
        }
      `;
      if (pages.length <= 1) return;
      const track = document.getElementById('feat-mob-carousel');
      const dotsWrap = document.getElementById('feat-mob-dots');
      let currentPage = 0;
      let autoTimer = null;
      let resumeTimer = null;
      let scrollSync = null;

      const setDot = (idx) => {
        currentPage = idx;
        dotsWrap?.querySelectorAll('.ad-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
      };
      const goPage = (idx) => {
        if (!track) return;
        track.scrollTo({ left: idx * (track.clientWidth || 1), behavior: reduceMotion ? 'auto' : 'smooth' });
        setDot(idx);
      };
      const stopTimers = () => {
        if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
        if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
      };
      const startAuto = () => {
        stopTimers();
        if (reduceMotion) return;
        autoTimer = setInterval(() => {
          if (!track || !track.isConnected) { stopTimers(); return; }
          goPage((currentPage + 1) % pages.length);
        }, 4500);
      };
      const pauseAndResume = () => {
        stopTimers();
        resumeTimer = setTimeout(() => { if (track?.isConnected) startAuto(); }, 4800);
      };
      dotsWrap?.querySelectorAll('.ad-dot').forEach((dot) => {
        dot.addEventListener('click', () => { goPage(Number(dot.dataset.fadPage)); pauseAndResume(); });
      });
      track?.addEventListener('scroll', () => {
        clearTimeout(scrollSync);
        scrollSync = setTimeout(() => {
          const w = track.clientWidth || 1;
          setDot(Math.max(0, Math.min(pages.length - 1, Math.round(track.scrollLeft / w))));
        }, 60);
      }, { passive: true });
      track?.addEventListener('touchstart', pauseAndResume, { passive: true });
      track?.addEventListener('pointerdown', pauseAndResume, { passive: true });
      startAuto();
      stopFeaturedAds = () => { stopTimers(); clearTimeout(scrollSync); };
      return;
    }

    // PC & Tablet Landscape: single row of 3 banners, auto-swipe if > 3
    const canSwipe = featuredBanners.length > 3;
    const visible = featuredBanners.slice(0, 3);
    const gridCls = visible.length >= 3 ? 'ad-grid-3' : visible.length >= 2 ? 'ad-grid-2' : '';

    if (!canSwipe) {
      featuredAdsEl.innerHTML = `<div class="ad-grid ${gridCls}">${visible.map(renderAdBanner).join('')}</div>`;
      return;
    }

    featuredAdsEl.innerHTML = `
      <div class="ad-grid ad-grid-3">
        ${visible.map((b, i) => `<div class="ad-swipe-slot" data-fslot="${i}"><div class="ad-swipe-track">${renderAdBanner(b)}</div></div>`).join('')}
      </div>
      <div class="ad-dots" id="feat-pc-dots" aria-label="Sponsored banner pages">
        ${featuredBanners.map((_, i) => `<button type="button" class="ad-dot ${i === 0 ? 'active' : ''}" data-fidx="${i}" aria-label="Show banner ${i + 1}"></button>`).join('')}
      </div>
    `;

    const slotEls = [0, 1, 2].map((i) => featuredAdsEl.querySelector(`[data-fslot="${i}"]`)).filter(Boolean);
    const dotsWrap = document.getElementById('feat-pc-dots');
    let offset = 0;
    let paused = false;
    let timer = null;
    const stepTimers = [];

    const updateDots = () => {
      dotsWrap?.querySelectorAll('.ad-dot').forEach((d, i) => d.classList.toggle('active', i === offset));
    };
    const goToOffset = (nextOffset, dir = 1) => {
      offset = ((nextOffset % featuredBanners.length) + featuredBanners.length) % featuredBanners.length;
      updateDots();
      slotEls.forEach((el, sIdx) => {
        const banner = featuredBanners[(offset + sIdx) % featuredBanners.length];
        const t = setTimeout(() => {
          if (el.isConnected) slideBannerSlot(el, banner, dir);
        }, reduceMotion ? 0 : sIdx * 90);
        stepTimers.push(t);
      });
    };

    dotsWrap?.querySelectorAll('.ad-dot').forEach((dot) => {
      dot.addEventListener('click', () => {
        const target = Number(dot.dataset.fidx);
        if (target === offset) return;
        goToOffset(target, target > offset ? 1 : -1);
      });
    });

    const onEnter = () => { paused = true; };
    const onLeave = () => { paused = false; };
    featuredAdsEl.addEventListener('mouseenter', onEnter);
    featuredAdsEl.addEventListener('mouseleave', onLeave);

    const cleanup = () => {
      if (timer) { clearInterval(timer); timer = null; }
      while (stepTimers.length) clearTimeout(stepTimers.pop());
      featuredAdsEl.removeEventListener('mouseenter', onEnter);
      featuredAdsEl.removeEventListener('mouseleave', onLeave);
    };

    if (!reduceMotion) {
      timer = setInterval(() => {
        if (!featuredAdsEl.isConnected) { cleanup(); return; }
        if (paused) return;
        goToOffset(offset + 1, 1);
      }, 4200);
    }
    stopFeaturedAds = cleanup;
  }

  mountHeroBanners();
  mountFeaturedBanners();
  const shopsPromo = banners.filter((x) => x.slot === 'after-featured-shops');
  const shopsPromoEl = document.getElementById('slot-after-featured-shops');
  if (shopsPromoEl) {
    if (shopsPromo.length) {
      const gridCls = shopsPromo.length >= 3 ? 'ad-grid-3' : shopsPromo.length >= 2 ? 'ad-grid-2' : '';
      shopsPromoEl.innerHTML = `<div class="ad-grid ${gridCls}">${shopsPromo.map(renderAdBanner).join('')}</div>`;
    } else {
      shopsPromoEl.innerHTML = '';
    }
  }
  bindBannerImageLoaders(root);

  const onHeroResize = () => {
    if (!afterHeroEl || !afterHeroEl.isConnected) {
      window.removeEventListener('resize', onHeroResize);
      if (stopHeroAds) { stopHeroAds(); stopHeroAds = null; }
      if (stopFeaturedAds) { stopFeaturedAds(); stopFeaturedAds = null; }
      return;
    }
    const nextMode = isPhoneView() ? 'mobile' : 'desktop';
    if (nextMode !== lastHeroAdsMode) {
      mountHeroBanners();
      mountFeaturedBanners();
      bindBannerImageLoaders(root);
      renderFeaturedShops(currentShopMode);
    }
  };
  window.addEventListener('resize', onHeroResize, { passive: true });

  const mapBox = document.getElementById('home-map-preview');
  const pins = mapRes.pins || [];
  if (window.L && mapBox) {
    const lat = Number(settings.map_default_lat || 7.126);
    const lng = Number(settings.map_default_lng || 80.082);
    const zoom = Number(settings.map_default_zoom || 13);
    const map = L.map(mapBox, { scrollWheelZoom: false }).setView([lat, lng], zoom);
    addTileLayer(map);
    const groups = groupMapPins(pins);
    const bounds = [];
    groups.forEach((g) => {
      const popupHtml = g.items.length > 1 ? buildGroupPopupHtml(g) : buildPinPopupHtml(g.items[0]);
      L.marker([g.lat, g.lng], { icon: createPinIcon(g.category, g.items.length) })
        .addTo(map)
        .bindPopup(popupHtml, { maxWidth: 300, minWidth: 272, offset: [0, -2] });
      bounds.push([g.lat, g.lng]);
    });
    if (bounds.length) map.fitBounds(bounds, { padding: [26, 26], maxZoom: 14 });
    setTimeout(() => map.invalidateSize(), 150);
  }
}
