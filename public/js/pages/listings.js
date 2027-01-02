import { getCachedApi, peekApiCache, escapeHtml, spinnerHtml } from '../api.js';
import { state, navigate } from '../state.js';
import { renderListingCard } from '../components/cards.js';
import { renderBannerSocial } from '../components/header.js';

function filterFromCompleteCatalog(catalog, qParams) {
  if (!Array.isArray(catalog) || catalog.length >= 200) return null;
  const complexKeys = [
    'q',
    'type',
    'province_id',
    'district_id',
    'area_id',
    'transmission',
    'fuel',
    'bedrooms',
    'furnished',
    'min_price',
    'max_price',
  ];
  for (const k of complexKeys) {
    if (String(qParams.get(k) || '').trim()) return null;
  }
  const rawCat = String(qParams.get('category') || '').toLowerCase();
  const featured = qParams.get('featured') === '1';
  const sort = qParams.get('sort') || 'newest';
  let list = catalog.filter((item) => {
    if ((rawCat === 'vehicle' || rawCat === 'house') && item.category !== rawCat) return false;
    if (featured && !item.is_featured) return false;
    return true;
  });
  list = list.slice();
  if (sort === 'price_asc') {
    list.sort((a, b) => (Number(a.price) - Number(b.price)) || (Number(b.id) - Number(a.id)));
  } else if (sort === 'price_desc') {
    list.sort((a, b) => (Number(b.price) - Number(a.price)) || (Number(b.id) - Number(a.id)));
  } else if (sort === 'views') {
    list.sort((a, b) => (Number(b.views || 0) - Number(a.views || 0)) || (Number(b.id) - Number(a.id)));
  } else {
    list.sort((a, b) => {
      const sa = a.status === 'active' ? 0 : 1;
      const sb = b.status === 'active' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      const ca = String(a.created_at || '');
      const cb = String(b.created_at || '');
      if (cb !== ca) return cb.localeCompare(ca);
      return Number(b.id) - Number(a.id);
    });
  }
  return list.slice(0, 60);
}

export async function renderListings(root, params) {
  const rawCat = String(params.get('category') || '').toLowerCase();
  const category = rawCat === 'vehicle' || rawCat === 'house' ? rawCat : 'all';
  const isAll = category === 'all';
  const isVeh = category === 'vehicle';
  const isHouse = category === 'house';
  const q = params.get('q') || '';
  const type = params.get('type') || '';
  const provinceId = params.get('province_id') || '';
  const districtId = params.get('district_id') || '';
  const areaId = params.get('area_id') || '';
  const transmission = params.get('transmission') || '';
  const fuel = params.get('fuel') || '';
  const bedrooms = params.get('bedrooms') || '';
  const furnished = params.get('furnished') || '';
  const minPrice = params.get('min_price') || '';
  const maxPrice = params.get('max_price') || '';
  const priceKey = `${minPrice}-${maxPrice}`;
  const priceRanges = isVeh
    ? [
        { key: '-', label: 'Any Price', min: '', max: '' },
        { key: '-3000', label: 'Under Rs. 3,000', min: '', max: '3000' },
        { key: '3000-7000', label: 'Rs. 3,000 – 7,000', min: '3000', max: '7000' },
        { key: '7000-12000', label: 'Rs. 7,000 – 12,000', min: '7000', max: '12000' },
        { key: '12000-20000', label: 'Rs. 12,000 – 20,000', min: '12000', max: '20000' },
        { key: '20000-', label: 'Rs. 20,000+ (Monthly)', min: '20000', max: '' },
      ]
    : isHouse
    ? [
        { key: '-', label: 'Any Price', min: '', max: '' },
        { key: '-30000', label: 'Under Rs. 30,000', min: '', max: '30000' },
        { key: '30000-45000', label: 'Rs. 30,000 – 45,000', min: '30000', max: '45000' },
        { key: '45000-60000', label: 'Rs. 45,000 – 60,000', min: '45000', max: '60000' },
        { key: '60000-', label: 'Rs. 60,000+', min: '60000', max: '' },
      ]
    : [
        { key: '-', label: 'Any Price', min: '', max: '' },
        { key: '-5000', label: 'Under Rs. 5,000', min: '', max: '5000' },
        { key: '5000-15000', label: 'Rs. 5,000 – 15,000', min: '5000', max: '15000' },
        { key: '15000-40000', label: 'Rs. 15,000 – 40,000', min: '15000', max: '40000' },
        { key: '40000-', label: 'Rs. 40,000+', min: '40000', max: '' },
      ];
  const featured = params.get('featured') || '';
  const sort = params.get('sort') || 'newest';

  const { provinces, districts, areas } = state.locations;
  const catLblInit = isAll ? 'listing' : isVeh ? 'vehicle listing' : 'property listing';
  const initQs = params.toString();
  const initUrl = initQs ? `/api/listings?${initQs}` : '/api/listings';
  const initCachedRes = peekApiCache(initUrl);
  const initCatalog = peekApiCache('/api/listings?limit=200')?.listings;
  const initList =
    initCachedRes?.listings ?? filterFromCompleteCatalog(initCatalog, params);
  const hasInitList = Array.isArray(initList);
  const initCountHtml = hasInitList
    ? `<strong>${initList.length}</strong> ${catLblInit}${initList.length === 1 ? '' : 's'} found`
    : spinnerHtml('Loading listings...', 'sm');
  const initGridHtml = hasInitList
    ? initList.length
      ? initList.map(renderListingCard).join('')
      : `<div class="empty-state" style="grid-column:1/-1"><h3>No matching listings</h3><p>Try widening your area, price range, or keyword filter.</p></div>`
    : spinnerHtml('Loading listings...');

  root.innerHTML = `
    <div class="page-banner has-banner-social">
      <div class="container">
        <h1>${isAll ? 'All Listings' : isVeh ? 'Vehicles for Rent' : 'Properties for Rent'}</h1>
      </div>
      ${renderBannerSocial()}
    </div>

    <div id="filter-backdrop" class="filter-backdrop"></div>

    <section class="section browse-section" style="padding-top:0;">
      <div class="browse-edge">
        <div class="browse-layout">
          <aside class="filter-sidebar" id="filter-sidebar" aria-label="Filter listings">
            <div class="filter-head">
              <h3>Filter Listings</h3>
              <button type="button" id="filter-close-btn" class="filter-close-btn" aria-label="Close filters">&times;</button>
            </div>
            <form id="browse-filter-form">
              <div class="field">
                <label>Category</label>
                <div class="inline-mode-switch cat-switch-stacked">
                  <button type="button" data-cat-btn="all" class="cat-btn-all ${isAll ? 'active' : ''}">All</button>
                  <button type="button" data-cat-btn="vehicle" class="${isVeh ? 'active' : ''}">Vehicles</button>
                  <button type="button" data-cat-btn="house" class="${isHouse ? 'active' : ''}">Properties</button>
                </div>
                <input type="hidden" name="category" value="${isAll ? '' : escapeHtml(category)}" id="f-category" />
              </div>

              <div class="field">
                <label for="f-q">Keyword</label>
                <input id="f-q" name="q" class="input" value="${escapeHtml(q)}" placeholder="Search title, road, rental..." />
              </div>

              <div class="field">
                <label for="f-province">Province</label>
                <select id="f-province" name="province_id" class="select">
                  <option value="">All Provinces</option>
                  ${provinces
                    .map(
                      (p) =>
                        `<option value="${p.id}" ${String(p.id) === provinceId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div class="field">
                <label for="f-district">District</label>
                <select id="f-district" name="district_id" class="select">
                  <option value="">All Districts</option>
                  ${districts
                    .filter((d) => !provinceId || String(d.province_id) === provinceId)
                    .map(
                      (d) =>
                        `<option value="${d.id}" ${String(d.id) === districtId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div class="field">
                <label for="f-area">Area</label>
                <select id="f-area" name="area_id" class="select">
                  <option value="">All Areas</option>
                  ${areas
                    .filter((a) => !districtId || String(a.district_id) === districtId)
                    .map(
                      (a) =>
                        `<option value="${a.id}" ${String(a.id) === areaId ? 'selected' : ''}>${escapeHtml(a.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>

              ${
                isVeh
                  ? `
                <div class="field">
                  <label for="f-type">Vehicle Type</label>
                  <select id="f-type" name="type" class="select">
                    <option value="">All Types</option>
                    ${['Car', 'Van', 'SUV', 'Three-Wheeler', 'Motorbike', 'Lorry']
                      .map((t) => `<option value="${t}" ${type === t ? 'selected' : ''}>${t}</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="f-trans">Transmission</label>
                  <select id="f-trans" name="transmission" class="select">
                    <option value="">Any</option>
                    <option value="Automatic" ${transmission === 'Automatic' ? 'selected' : ''}>Automatic</option>
                    <option value="Manual" ${transmission === 'Manual' ? 'selected' : ''}>Manual</option>
                  </select>
                </div>
                <div class="field">
                  <label for="f-fuel">Fuel</label>
                  <select id="f-fuel" name="fuel" class="select">
                    <option value="">Any</option>
                    ${['Petrol', 'Diesel', 'Hybrid', 'Electric']
                      .map((f) => `<option value="${f}" ${fuel === f ? 'selected' : ''}>${f}</option>`)
                      .join('')}
                  </select>
                </div>
              `
                  : isHouse
                  ? `
                <div class="field">
                  <label for="f-type">Property Type</label>
                  <select id="f-type" name="type" class="select">
                    <option value="">All Types</option>
                    ${['House', 'Annex', 'Upstairs Unit', 'Room', 'Commercial']
                      .map((t) => `<option value="${t}" ${type === t ? 'selected' : ''}>${t}</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="f-bed">Bedrooms</label>
                  <select id="f-bed" name="bedrooms" class="select">
                    <option value="">Any</option>
                    ${['1', '2', '3', '4']
                      .map((b) => `<option value="${b}" ${bedrooms === b ? 'selected' : ''}>${b} Bedroom${b === '1' ? '' : 's'}</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="f-furn">Furnishing</label>
                  <select id="f-furn" name="furnished" class="select">
                    <option value="">Any</option>
                    ${['Unfurnished', 'Semi-Furnished', 'Furnished']
                      .map((f) => `<option value="${f}" ${furnished === f ? 'selected' : ''}>${f}</option>`)
                      .join('')}
                  </select>
                </div>
              `
                  : ''
              }

              <div class="field">
                <label for="f-price-range">Price Range</label>
                <select id="f-price-range" class="select">
                  ${priceRanges
                    .map(
                      (r) =>
                        `<option value="${r.key}" data-min="${r.min}" data-max="${r.max}" ${priceKey === r.key ? 'selected' : ''}>${escapeHtml(r.label)}</option>`
                    )
                    .join('')}
                </select>
                <input type="hidden" name="min_price" id="f-min" value="${escapeHtml(minPrice)}" />
                <input type="hidden" name="max_price" id="f-max" value="${escapeHtml(maxPrice)}" />
              </div>

              <div class="field">
                <label class="checkbox-row">
                  <input type="checkbox" name="featured" value="1" ${featured === '1' ? 'checked' : ''} />
                  Featured only
                </label>
              </div>

              <button type="button" id="reset-filters-btn" class="btn btn-outline btn-block">Reset Filters</button>
              <button type="button" id="filter-done-btn" class="btn btn-yellow btn-block filter-done-btn">Show Results</button>
            </form>
          </aside>

          <div class="browse-results">
            <div class="results-toolbar">
              <div id="results-count">${initCountHtml}</div>
              <div class="results-actions">
                <button type="button" id="filter-side-tab" class="btn btn-yellow btn-sm mobile-filter-btn" aria-label="Open filters">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M3.792 2.938A49.069 49.069 0 0 1 12 2.25c2.797 0 5.54.236 8.209.688a1.857 1.857 0 0 1 1.541 1.836v1.044a3 3 0 0 1-.879 2.121l-6.182 6.182a1.5 1.5 0 0 0-.439 1.061v2.927a3 3 0 0 1-1.658 2.684l-1.757.878A.75.75 0 0 1 9.75 21v-5.818a1.5 1.5 0 0 0-.44-1.06L3.13 7.938a3 3 0 0 1-.879-2.121V4.774c0-.897.64-1.683 1.542-1.836Z" clip-rule="evenodd"/></svg>
                  Filter
                </button>
                <label for="sort-select" class="sort-label">Sort:</label>
                <select id="sort-select" class="select">
                  <option value="newest" ${sort === 'newest' ? 'selected' : ''}>Newest First</option>
                  <option value="price_asc" ${sort === 'price_asc' ? 'selected' : ''}>Price: Low to High</option>
                  <option value="price_desc" ${sort === 'price_desc' ? 'selected' : ''}>Price: High to Low</option>
                  <option value="views" ${sort === 'views' ? 'selected' : ''}>Most Viewed</option>
                </select>
                <a href="${isAll ? '/map' : `/map?category=${escapeHtml(category)}`}" data-link class="btn btn-dark btn-sm">Map</a>
              </div>
            </div>
            <div class="listings-grid" id="browse-results-grid">${initGridHtml}</div>
          </div>
        </div>
      </div>
    </section>
  `;

  const form = document.getElementById('browse-filter-form');
  const provSel = document.getElementById('f-province');
  const distSel = document.getElementById('f-district');
  const areaSel = document.getElementById('f-area');

  const sortSel = document.getElementById('sort-select');
  const priceSel = document.getElementById('f-price-range');
  const minInput = document.getElementById('f-min');
  const maxInput = document.getElementById('f-max');
  const countEl = document.getElementById('results-count');
  const gridEl = document.getElementById('browse-results-grid');
  let reqSeq = 0;
  let debounceTimer = null;

  function collectParams() {
    const fd = new FormData(form);
    const next = new URLSearchParams();
    if (!isAll) next.set('category', category);
    for (const [k, v] of fd.entries()) {
      const val = String(v).trim();
      if (val) next.set(k, val);
    }
    const s = sortSel.value;
    if (s && s !== 'newest') next.set('sort', s);
    return next;
  }

  function renderResultsList(list) {
    const catLbl = isAll ? 'listing' : isVeh ? 'vehicle listing' : 'property listing';
    countEl.innerHTML = `<strong>${list.length}</strong> ${catLbl}${list.length === 1 ? '' : 's'} found`;
    gridEl.style.opacity = '';
    gridEl.innerHTML = list.length
      ? list.map(renderListingCard).join('')
      : `<div class="empty-state" style="grid-column:1/-1"><h3>No matching listings</h3><p>Try widening your area, price range, or keyword filter.</p></div>`;
  }

  async function runFilter({ updateUrl = true } = {}) {
    const seq = ++reqSeq;
    const next = collectParams();
    const qs = next.toString();
    const url = qs ? `/api/listings?${qs}` : '/api/listings';
    if (updateUrl) {
      history.replaceState({}, '', qs ? `/listings?${qs}` : '/listings');
    }

    const cachedRes = peekApiCache(url);
    const derived =
      cachedRes?.listings ?? filterFromCompleteCatalog(peekApiCache('/api/listings?limit=200')?.listings, next);
    if (Array.isArray(derived)) {
      renderResultsList(derived);
      return;
    }

    if (gridEl.querySelector('.card')) {
      gridEl.style.transition = 'opacity 0.12s';
      gridEl.style.opacity = '0.55';
    }
    try {
      const res = await getCachedApi(url, 25_000);
      if (seq !== reqSeq) return; // ignore stale response
      renderResultsList(res.listings || []);
    } catch (err) {
      if (seq !== reqSeq) return;
      gridEl.style.opacity = '';
      gridEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  }

  if (provSel && distSel && areaSel) {
    provSel.addEventListener('change', () => {
      const pid = provSel.value;
      distSel.innerHTML =
        `<option value="">All Districts</option>` +
        districts
          .filter((d) => !pid || String(d.province_id) === pid)
          .map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`)
          .join('');
      const allowedDists = new Set(
        districts.filter((d) => !pid || String(d.province_id) === pid).map((d) => String(d.id))
      );
      areaSel.innerHTML =
        `<option value="">All Areas</option>` +
        areas
          .filter((a) => !pid || allowedDists.has(String(a.district_id)))
          .map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`)
          .join('');
      runFilter();
    });

    distSel.addEventListener('change', () => {
      const did = distSel.value;
      const pid = provSel.value;
      const allowedDists = new Set(
        districts.filter((d) => !pid || String(d.province_id) === pid).map((d) => String(d.id))
      );
      areaSel.innerHTML =
        `<option value="">All Areas</option>` +
        areas
          .filter((a) => (did ? String(a.district_id) === did : !pid || allowedDists.has(String(a.district_id))))
          .map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`)
          .join('');
      runFilter();
    });
  }

  form.querySelectorAll('[data-cat-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextCat = btn.dataset.catBtn;
      navigate(nextCat === 'all' ? '/listings' : `/listings?category=${nextCat}`);
    });
  });

  if (priceSel && minInput && maxInput) {
    priceSel.addEventListener('change', () => {
      const opt = priceSel.selectedOptions[0];
      minInput.value = opt?.dataset.min || '';
      maxInput.value = opt?.dataset.max || '';
      runFilter();
    });
  }

  // Live filtering on all dropdowns & checkbox (province/district/price already wired above)
  form.querySelectorAll('select, input[type="checkbox"]').forEach((el) => {
    if (el === provSel || el === distSel || el === priceSel) return;
    el.addEventListener('change', () => runFilter());
  });

  // Debounced live filtering on keyword input (keeps focus)
  form.querySelectorAll('input[type="text"], input:not([type])').forEach((el) => {
    el.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => runFilter(), 220);
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(debounceTimer);
    runFilter();
  });

  sortSel.addEventListener('change', () => runFilter());

  document.getElementById('reset-filters-btn').addEventListener('click', () => {
    document.body.style.overflow = '';
    navigate('/listings');
  });

  const filterSidebar = document.getElementById('filter-sidebar');
  const filterBackdrop = document.getElementById('filter-backdrop');
  const openFilter = () => {
    filterSidebar?.classList.add('open');
    filterBackdrop?.classList.add('open');
    document.body.style.overflow = 'hidden';
  };
  const closeFilter = () => {
    filterSidebar?.classList.remove('open');
    filterBackdrop?.classList.remove('open');
    document.body.style.overflow = '';
  };
  document.getElementById('filter-side-tab')?.addEventListener('click', openFilter);
  document.getElementById('filter-close-btn')?.addEventListener('click', closeFilter);
  document.getElementById('filter-done-btn')?.addEventListener('click', closeFilter);
  filterBackdrop?.addEventListener('click', closeFilter);

  if (!hasInitList) {
    await runFilter({ updateUrl: false });
  }
}
