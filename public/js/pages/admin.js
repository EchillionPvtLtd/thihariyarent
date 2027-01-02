import {
  apiRequest,
  escapeHtml,
  formatPrice,
  formatUnit,
  initials,
  extractCoordsFromMapUrl,
  openModal,
  closeModal,
  confirmAction,
  setButtonBusy,
  showAlert,
  toast,
  spinnerHtml,
  icon,
  uiIcon,
} from '../api.js';
import { state, navigate, refreshBootstrap } from '../state.js';
import { renderHeader, renderFooter } from '../components/header.js';
import { firebaseSignOut } from '../firebaseClient.js';
import { initPickerMap } from '../components/mapHelper.js';

const VALID_TABS = new Set([
  'overview',
  'users',
  'listings',
  'settings',
  'locations',
  'banners',
  'messages',
]);

export async function renderAdmin(root, params) {
  if (!state.user || state.user.role !== 'admin') {
    root.innerHTML = `
      <div class="container section">
        <div class="empty-state">
          <h3>Admin access required</h3>
          <p>Please sign in with an administrator account.</p>
          <a href="/login" data-link class="btn btn-yellow" style="margin-top:12px;">Sign In</a>
        </div>
      </div>
    `;
    return;
  }

  const initialTab = params.get('tab') || 'overview';
  let activeTab = VALID_TABS.has(initialTab) ? initialTab : 'overview';
  let overviewCounts = { pendingApprovals: 0, unreadMessages: 0 };

  let listings = [];
  let listingQuery = '';
  let listingCatFilter = 'all';
  let listingStatusFilter = 'all';

  let users = [];
  let userQuery = '';
  let userFilter = 'all';

  let banners = [];

  let messages = [];
  let msgFilter = 'all';
  let tabRenderSeq = 0;

  async function runAction(btn, fn) {
    if (btn?.disabled) return;
    const done = setButtonBusy(btn, '');
    try {
      await fn();
    } catch (err) {
      toast(err.message || 'Action failed.', 'error');
    } finally {
      if (btn && btn.isConnected) done();
    }
  }

  function updateNavBadges() {
    const pCount = Number(overviewCounts.pendingApprovals || 0);
    const mCount = Number(overviewCounts.unreadMessages || 0);
    const pBadge = root.querySelector('[data-badge="users"]');
    const mBadge = root.querySelector('[data-badge="messages"]');
    const bellBadge = root.querySelector('[data-badge="bell"]');
    if (pBadge) {
      pBadge.textContent = String(pCount);
      pBadge.hidden = pCount === 0;
    }
    if (mBadge) {
      mBadge.textContent = String(mCount);
      mBadge.hidden = mCount === 0;
    }
    if (bellBadge) {
      const totalAttn = pCount + mCount;
      bellBadge.textContent = String(totalAttn);
      bellBadge.hidden = totalAttn === 0;
    }
  }

  async function syncOverviewCounts() {
    try {
      const ov = await apiRequest('/api/admin/overview');
      overviewCounts = ov.counts || overviewCounts;
      updateNavBadges();
      return ov;
    } catch {
      return null;
    }
  }

  const TAB_TITLES = {
    overview: 'DASHBOARD',
    users: 'USERS & RENTALS',
    listings: 'LISTINGS',
    messages: 'MESSAGES',
    locations: 'LOCATIONS',
    banners: 'AD BANNERS',
    settings: 'SETTINGS',
  };

  function closeMobileSidebar() {
    root.querySelector('.adm-shell')?.classList.remove('is-nav-open');
  }

  function switchTab(tab, opts = {}) {
    if (!VALID_TABS.has(tab)) return;
    activeTab = tab;
    if (opts.userFilter) userFilter = opts.userFilter;
    if (opts.msgFilter) msgFilter = opts.msgFilter;
    if (opts.listingStatusFilter) listingStatusFilter = opts.listingStatusFilter;
    const nextUrl = tab === 'overview' ? '/admin' : `/admin?tab=${encodeURIComponent(tab)}`;
    if (location.pathname + location.search !== nextUrl) {
      history.replaceState({}, '', nextUrl);
    }
    root.querySelectorAll('[data-atab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.atab === tab);
    });
    const pageTitleEl = root.querySelector('#adm-page-title');
    if (pageTitleEl) pageTitleEl.textContent = TAB_TITLES[tab] || 'ADMIN';
    const quickBtns = root.querySelector('#adm-page-actions');
    if (quickBtns) quickBtns.hidden = tab !== 'overview';
    closeMobileSidebar();
    const body = document.getElementById('admin-tab-body');
    if (body) renderTabContent(body);
  }

  function formatBytes(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  }

  function formatPctLabel(used, limit) {
    const pct = (Number(used || 0) / Math.max(1, Number(limit || 1))) * 100;
    if (pct > 0 && pct < 0.1) return '<0.1%';
    return `${pct.toFixed(1)}%`;
  }

  // =========================================================
  // TAB: OVERVIEW
  // =========================================================
  async function renderOverviewTab(container, isStale = () => false) {
    const ov = await apiRequest('/api/admin/overview');
    if (isStale()) return;
    overviewCounts = ov.counts || overviewCounts;
    updateNavBadges();
    const c = ov.counts;
    const s = ov.settings;
    const ch = ov.charts || {};
    const storage = ov.storage || {};
    const turso = storage.turso || { usedBytes: 0, limitBytes: 5 * 1024 * 1024 * 1024, tables: 0 };
    const cld = storage.cloudinary || { configured: false, usedBytes: 0, limitBytes: 25 * 1024 * 1024 * 1024, objects: 0 };
    const recentListings = Array.isArray(ov.recentListings) ? ov.recentListings : [];
    const recentMessages = Array.isArray(ov.recentMessages) ? ov.recentMessages : [];

    const tursoPct = Math.min(100, Math.max(0, (turso.usedBytes / Math.max(1, turso.limitBytes)) * 100));
    const cldPct = Math.min(100, Math.max(0, (cld.usedBytes / Math.max(1, cld.limitBytes)) * 100));
    const tursoFree = Math.max(0, turso.limitBytes - turso.usedBytes);
    const cldFree = Math.max(0, cld.limitBytes - cld.usedBytes);

    const pendingCount = Number(c.pendingApprovals || 0);
    const unreadCount = Number(c.unreadMessages || 0);
    const activeListingsCount = Number(c.activeListings ?? ch.listingsByStatus?.active ?? 0);

    // Chart data prep
    const catVeh = Number(ch.listingsByCategory?.vehicle ?? c.vehicles ?? 0);
    const catHouse = Number(ch.listingsByCategory?.house ?? c.houses ?? 0);
    const catTotal = Math.max(1, catVeh + catHouse);
    const vehPct = Math.round((catVeh / catTotal) * 100);
    const housePct = catVeh + catHouse > 0 ? 100 - vehPct : 0;
    const donutR = 52;
    const donutC = 2 * Math.PI * donutR;
    const vehArc = (catVeh / catTotal) * donutC;
    const houseArc = (catHouse / catTotal) * donutC;

    const viewsVeh = Number(ch.viewsByCategory?.vehicle ?? 0);
    const viewsHouse = Number(ch.viewsByCategory?.house ?? 0);

    const st = ch.listingsByStatus || { active: 0, rented: 0, pending: 0, hidden: 0 };
    const stTotal = Math.max(1, st.active + st.rented + st.pending + st.hidden);
    const statusItems = [
      { key: 'active', label: 'Active', val: Number(st.active || 0), color: '#16a34a' },
      { key: 'rented', label: 'Rented', val: Number(st.rented || 0), color: '#facc15' },
      { key: 'pending', label: 'Pending', val: Number(st.pending || 0), color: '#e52424' },
      { key: 'hidden', label: 'Hidden', val: Number(st.hidden || 0), color: '#94a3b8' },
    ];

    const months = Array.isArray(ch.listingsByMonth) ? ch.listingsByMonth : [];
    const maxMonth = Math.max(1, ...months.map((m) => Number(m.total || 0)));

    const areasChart = Array.isArray(ch.listingsByArea) ? ch.listingsByArea : [];
    const maxArea = Math.max(1, ...areasChart.map((a) => Number(a.total || 0)));

    const ua = ch.usersByApproval || { approved: 0, pending: 0, denied: 0 };
    const ut = ch.usersByType || { vehicle: 0, house: 0, both: 0, verified: 0 };
    const uaTotal = Math.max(1, Number(ua.approved || 0) + Number(ua.pending || 0) + Number(ua.denied || 0));
    const verifiedPct = Math.round((Number(ut.verified || 0) / Math.max(1, Number(c.users || 0))) * 100);

    container.innerHTML = `
      <div class="adm-storage-grid">
        <div class="adm-storage-card">
          <div class="adm-storage-head">
            <strong>Turso (database)</strong>
            <button type="button" class="adm-storage-link" data-jump="settings">Settings</button>
          </div>
          <div class="adm-storage-metric-row">
            <div class="adm-storage-val"><strong>${formatBytes(turso.usedBytes)}</strong> <span>of ${formatBytes(turso.limitBytes)} used</span></div>
            <span class="adm-storage-pct">${formatPctLabel(turso.usedBytes, turso.limitBytes)}</span>
          </div>
          <div class="adm-storage-track">
            <div class="adm-storage-fill" style="width:${Math.max(turso.usedBytes > 0 ? 1.5 : 0, tursoPct).toFixed(2)}%;"></div>
          </div>
          <div class="adm-storage-foot">${formatBytes(tursoFree)} free &middot; ${turso.tables || 0} tables</div>
        </div>

        <div class="adm-storage-card">
          <div class="adm-storage-head">
            <strong>Cloudinary (photos)</strong>
            <button type="button" class="adm-storage-link" data-jump="banners">Banners</button>
          </div>
          <div class="adm-storage-metric-row">
            <div class="adm-storage-val"><strong>${formatBytes(cld.usedBytes)}</strong> <span>of ${formatBytes(cld.limitBytes)} used</span></div>
            <span class="adm-storage-pct">${formatPctLabel(cld.usedBytes, cld.limitBytes)}</span>
          </div>
          <div class="adm-storage-track">
            <div class="adm-storage-fill" style="width:${Math.max(cld.usedBytes > 0 ? 1.5 : 0, cldPct).toFixed(2)}%;"></div>
          </div>
          <div class="adm-storage-foot">${cld.error ? `Status: ${escapeHtml(cld.error)}` : `${formatBytes(cldFree)} free &middot; ${cld.objects || 0} images`}</div>
        </div>
      </div>

      <div class="adm-kpi-grid is-4col">
        <div class="adm-kpi">
          <div class="adm-kpi-label">Total Listings</div>
          <div class="adm-kpi-value">${c.totalListings}</div>
          <div class="adm-kpi-sub">${c.featuredListings || 0} featured on Home</div>
        </div>
        <div class="adm-kpi is-yellow">
          <div class="adm-kpi-label">Active Listings</div>
          <div class="adm-kpi-value">${activeListingsCount}</div>
          <div class="adm-kpi-sub">${(viewsVeh + viewsHouse).toLocaleString('en-LK')} total views</div>
        </div>
        <div class="adm-kpi">
          <div class="adm-kpi-label">Vehicles</div>
          <div class="adm-kpi-value">${c.vehicles}</div>
          <div class="adm-kpi-sub">${viewsVeh.toLocaleString('en-LK')} views</div>
        </div>
        <div class="adm-kpi">
          <div class="adm-kpi-label">Properties</div>
          <div class="adm-kpi-value">${c.houses}</div>
          <div class="adm-kpi-sub">${viewsHouse.toLocaleString('en-LK')} views</div>
        </div>
        <div class="adm-kpi">
          <div class="adm-kpi-label">Accounts &amp; Rentals</div>
          <div class="adm-kpi-value">${c.users}</div>
          <div class="adm-kpi-sub">${ut.verified || 0} verified &middot; ${c.featuredShops} featured</div>
        </div>
        <div class="adm-kpi ${pendingCount > 0 ? 'is-danger' : ''}">
          <div class="adm-kpi-label">Pending Approvals</div>
          <div class="adm-kpi-value">${pendingCount}</div>
          <div class="adm-kpi-sub">${pendingCount > 0 ? 'Waiting for review' : 'All caught up'}</div>
        </div>
        <div class="adm-kpi ${unreadCount > 0 ? 'is-yellow' : ''}">
          <div class="adm-kpi-label">Unread Messages</div>
          <div class="adm-kpi-value">${unreadCount}</div>
          <div class="adm-kpi-sub">Inquiries &amp; requests</div>
        </div>
        <div class="adm-kpi">
          <div class="adm-kpi-label">Active Banners</div>
          <div class="adm-kpi-value">${c.banners}</div>
          <div class="adm-kpi-sub">${c.areas} areas covered</div>
        </div>
      </div>

      ${
        pendingCount > 0 || unreadCount > 0
          ? `
        <div class="adm-attention-bar">
          ${
            pendingCount > 0
              ? `
            <div class="adm-attn-item is-danger">
              <div>
                <strong>${pendingCount} Pending Account Approval${pendingCount === 1 ? '' : 's'}</strong>
                <span>New rental accounts are waiting for your review.</span>
              </div>
              <button type="button" class="btn btn-sm btn-yellow" data-jump="users" data-jfilter="pending">Review Accounts</button>
            </div>
          `
              : ''
          }
          ${
            unreadCount > 0
              ? `
            <div class="adm-attn-item">
              <div>
                <strong>${unreadCount} Unread Message${unreadCount === 1 ? '' : 's'}</strong>
                <span>Check contact inquiries and verification requests.</span>
              </div>
              <button type="button" class="btn btn-sm btn-dark" data-jump="messages" data-jfilter="unread">Open Messages</button>
            </div>
          `
              : ''
          }
        </div>
      `
          : ''
      }

      <div class="adm-charts-grid">
        <div class="adm-card adm-chart-card">
          <div class="adm-card-head">
            <div>
              <h2>Listings by Category</h2>
              <p class="adm-card-sub">Vehicles vs Properties split</p>
            </div>
          </div>
          <div class="adm-donut-layout">
            <div class="adm-donut-wrap">
              <svg viewBox="0 0 140 140" class="adm-donut-svg" aria-label="Listings by category chart">
                <circle cx="70" cy="70" r="${donutR}" fill="none" stroke="#eef1f6" stroke-width="18" />
                ${
                  catVeh + catHouse > 0
                    ? `
                  <circle cx="70" cy="70" r="${donutR}" fill="none" stroke="#facc15" stroke-width="18"
                    stroke-dasharray="${vehArc.toFixed(2)} ${donutC.toFixed(2)}"
                    transform="rotate(-90 70 70)" />
                  <circle cx="70" cy="70" r="${donutR}" fill="none" stroke="#0a0a0a" stroke-width="18"
                    stroke-dasharray="${houseArc.toFixed(2)} ${donutC.toFixed(2)}"
                    stroke-dashoffset="${(-vehArc).toFixed(2)}"
                    transform="rotate(-90 70 70)" />
                `
                    : ''
                }
              </svg>
              <div class="adm-donut-center">
                <strong>${catVeh + catHouse}</strong>
                <span>Total</span>
              </div>
            </div>
            <div class="adm-chart-legend">
              <div class="adm-legend-row">
                <span class="adm-swatch" style="background:#facc15;"></span>
                <span class="adm-legend-label">Vehicles</span>
                <strong>${catVeh}</strong>
                <span class="adm-legend-pct">${vehPct}%</span>
              </div>
              <div class="adm-legend-row">
                <span class="adm-swatch" style="background:#0a0a0a;"></span>
                <span class="adm-legend-label">Properties</span>
                <strong>${catHouse}</strong>
                <span class="adm-legend-pct">${housePct}%</span>
              </div>
              <div class="adm-legend-divider"></div>
              <div class="adm-legend-row is-sub">
                <span class="adm-legend-label">Vehicle views</span>
                <strong>${viewsVeh.toLocaleString('en-LK')}</strong>
              </div>
              <div class="adm-legend-row is-sub">
                <span class="adm-legend-label">Property views</span>
                <strong>${viewsHouse.toLocaleString('en-LK')}</strong>
              </div>
            </div>
          </div>
        </div>

        <div class="adm-card adm-chart-card">
          <div class="adm-card-head">
            <div>
              <h2>Listing Status Breakdown</h2>
              <p class="adm-card-sub">Current moderation &amp; availability state</p>
            </div>
          </div>
          <div class="adm-stacked-bar" role="img" aria-label="Listing status distribution">
            ${statusItems
              .filter((it) => it.val > 0)
              .map(
                (it) =>
                  `<div class="adm-stacked-seg" style="width:${((it.val / stTotal) * 100).toFixed(2)}%;background:${it.color};" title="${escapeHtml(it.label)}: ${it.val}"></div>`
              )
              .join('')}
          </div>
          <div class="adm-hbar-list">
            ${statusItems
              .map((it) => {
                const pct = Math.round((it.val / stTotal) * 100);
                return `
                  <div class="adm-hbar-row">
                    <div class="adm-hbar-top">
                      <span class="adm-hbar-label"><span class="adm-swatch" style="background:${it.color};"></span>${escapeHtml(it.label)}</span>
                      <span class="adm-hbar-val"><strong>${it.val}</strong> (${pct}%)</span>
                    </div>
                    <div class="adm-hbar-track">
                      <div class="adm-hbar-fill" style="width:${pct}%;background:${it.color};"></div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="adm-card adm-chart-card">
          <div class="adm-card-head">
            <div>
              <h2>Listings Added (Last 6 Months)</h2>
              <p class="adm-card-sub">Monthly Vehicles &amp; Properties activity</p>
            </div>
            <div class="adm-mini-legend">
              <span><i class="adm-swatch" style="background:#facc15;"></i>Vehicles</span>
              <span><i class="adm-swatch" style="background:#0a0a0a;"></i>Properties</span>
            </div>
          </div>
          <div class="adm-col-chart" role="img" aria-label="Monthly listings added bar chart">
            ${months
              .map((m) => {
                const vH = Math.round((m.vehicles / maxMonth) * 100);
                const hH = Math.round((m.houses / maxMonth) * 100);
                return `
                  <div class="adm-col-item" title="${escapeHtml(m.label)}: ${m.vehicles} vehicles, ${m.houses} properties (${m.total} total)">
                    <div class="adm-col-count">${m.total}</div>
                    <div class="adm-col-bars">
                      <div class="adm-col-bar" style="height:${m.vehicles > 0 ? Math.max(8, vH) : 0}%;background:#facc15;"></div>
                      <div class="adm-col-bar" style="height:${m.houses > 0 ? Math.max(8, hH) : 0}%;background:#0a0a0a;"></div>
                    </div>
                    <div class="adm-col-label">${escapeHtml(m.label)}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="adm-card adm-chart-card">
          <div class="adm-card-head">
            <div>
              <h2>Top Areas by Listings</h2>
              <p class="adm-card-sub">Vehicles (yellow) + Properties (black)</p>
            </div>
          </div>
          ${
            !areasChart.length
              ? `<div class="adm-empty">No listings yet to display area distribution.</div>`
              : `
            <div class="adm-hbar-list">
              ${areasChart
                .map((a) => {
                  const vW = (a.vehicles / maxArea) * 100;
                  const hW = (a.houses / maxArea) * 100;
                  return `
                    <div class="adm-hbar-row" title="${escapeHtml(a.name)}: ${a.vehicles} vehicles, ${a.houses} properties">
                      <div class="adm-hbar-top">
                        <span class="adm-hbar-label">${escapeHtml(a.name)}</span>
                        <span class="adm-hbar-val"><strong>${a.total}</strong> (${a.vehicles}V / ${a.houses}P)</span>
                      </div>
                      <div class="adm-hbar-track adm-hbar-stack">
                        <div class="adm-hbar-fill" style="width:${vW.toFixed(1)}%;background:#facc15;"></div>
                        <div class="adm-hbar-fill" style="width:${hW.toFixed(1)}%;background:#0a0a0a;"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          }
        </div>
      </div>

      <div class="adm-card">
        <div class="adm-card-head">
          <div>
            <h2>Accounts Health</h2>
            <p class="adm-card-sub">Approval status &amp; verification coverage across ${c.users} accounts</p>
          </div>
          <button type="button" class="btn btn-sm btn-outline" data-jump="users">Manage Users</button>
        </div>
        <div class="adm-acct-metrics">
          <div class="adm-acct-box">
            <span class="adm-kpi-label">Approved</span>
            <strong>${ua.approved || 0}</strong>
            <div class="adm-hbar-track"><div class="adm-hbar-fill" style="width:${Math.round(((ua.approved || 0) / uaTotal) * 100)}%;background:#16a34a;"></div></div>
          </div>
          <div class="adm-acct-box">
            <span class="adm-kpi-label">Pending Review</span>
            <strong>${ua.pending || 0}</strong>
            <div class="adm-hbar-track"><div class="adm-hbar-fill" style="width:${Math.round(((ua.pending || 0) / uaTotal) * 100)}%;background:#facc15;"></div></div>
          </div>
          <div class="adm-acct-box">
            <span class="adm-kpi-label">Denied</span>
            <strong>${ua.denied || 0}</strong>
            <div class="adm-hbar-track"><div class="adm-hbar-fill" style="width:${Math.round(((ua.denied || 0) / uaTotal) * 100)}%;background:#e52424;"></div></div>
          </div>
          <div class="adm-acct-box">
            <span class="adm-kpi-label">Verified Rentals</span>
            <strong>${ut.verified || 0} <small class="adm-muted">(${verifiedPct}%)</small></strong>
            <div class="adm-hbar-track"><div class="adm-hbar-fill" style="width:${verifiedPct}%;background:#0a0a0a;"></div></div>
          </div>
        </div>
      </div>

      <div class="adm-recent-grid">
        <div class="adm-card adm-recent-card">
          <div class="adm-card-head">
            <h2>Recent Listings</h2>
            <button type="button" class="btn btn-sm btn-outline" data-jump="listings">All Listings</button>
          </div>
          ${
            !recentListings.length
              ? `<div class="adm-recent-empty">No listings yet.</div>`
              : `
            <div class="adm-recent-list">
              ${recentListings
                .map(
                  (l) => `
                <a href="/listings/${l.id}" target="_blank" rel="noopener" class="adm-recent-item">
                  ${
                    l.thumbnail
                      ? `<img src="${escapeHtml(l.thumbnail)}" alt="" class="adm-recent-thumb" />`
                      : `<span class="adm-recent-thumb adm-thumb-empty">${l.category === 'vehicle' ? 'VEH' : 'PROP'}</span>`
                  }
                  <div class="adm-recent-info">
                    <strong>${escapeHtml(l.title)}</strong>
                    <span>Rs. ${formatPrice(l.price)} ${formatUnit(l.price_unit)} &middot; ${escapeHtml(l.area_name || 'Thihariya')}</span>
                  </div>
                  <span class="badge ${l.status === 'active' ? 'badge-green' : l.status === 'rented' ? 'badge-yellow' : 'badge-hidden'}">${escapeHtml(l.status)}</span>
                </a>
              `
                )
                .join('')}
            </div>
          `
          }
        </div>

        <div class="adm-card adm-recent-card">
          <div class="adm-card-head">
            <h2>Latest Messages</h2>
            <button type="button" class="btn btn-sm btn-outline" data-jump="messages">All Messages</button>
          </div>
          ${
            !recentMessages.length
              ? `<div class="adm-recent-empty">No messages yet.</div>`
              : `
            <div class="adm-recent-list">
              ${recentMessages
                .map(
                  (m) => `
                <div class="adm-recent-item">
                  <div class="adm-recent-info">
                    <strong>${escapeHtml(m.name)}${m.subject ? ` &middot; <small class="adm-muted">${escapeHtml(m.subject)}</small>` : ''}</strong>
                    <span>${escapeHtml(String(m.message || '').slice(0, 88))}${String(m.message || '').length > 88 ? '...' : ''}</span>
                  </div>
                  <span class="badge ${m.is_read ? 'badge-green' : 'badge-yellow'}">${m.is_read ? 'Read' : 'New'}</span>
                </div>
              `
                )
                .join('')}
            </div>
          `
          }
        </div>
      </div>

      <div class="adm-card">
        <div class="adm-card-head">
          <h2>Current Platform Rules</h2>
          <button type="button" class="btn btn-sm btn-outline" data-jump="settings">Edit Rules</button>
        </div>
        <div class="specs-table">
          <div class="spec-item"><span class="spec-label">Max Vehicles / User</span><span class="spec-val">${escapeHtml(s.max_vehicles_per_user)}</span></div>
          <div class="spec-item"><span class="spec-label">Max Properties / User</span><span class="spec-val">${escapeHtml(s.max_houses_per_user)}</span></div>
          <div class="spec-item"><span class="spec-label">Max Images / Listing</span><span class="spec-val">${escapeHtml(s.max_images_per_listing)}</span></div>
          <div class="spec-item"><span class="spec-label">Default Map Center</span><span class="spec-val">${escapeHtml(s.map_default_lat)}, ${escapeHtml(s.map_default_lng)} (z${escapeHtml(s.map_default_zoom)})</span></div>
          <div class="spec-item"><span class="spec-label">Areas Covered</span><span class="spec-val">${c.areas}</span></div>
          <div class="spec-item"><span class="spec-label">Active Ad Banners</span><span class="spec-val">${c.banners}</span></div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.jump;
        const jf = btn.dataset.jfilter;
        if (target === 'users' && jf) switchTab(target, { userFilter: jf });
        else if (target === 'messages' && jf) switchTab(target, { msgFilter: jf });
        else switchTab(target);
      });
    });
  }

  // =========================================================
  // TAB: SETTINGS
  // =========================================================
  async function renderSettingsTab(container, isStale = () => false) {
    const res = await apiRequest('/api/admin/settings');
    if (isStale()) return;
    const s = res.settings || {};

    container.innerHTML = `
      <div class="adm-card">
        <div class="adm-card-head">
          <div>
            <h2>Site Settings &amp; Upload Limits</h2>
            <p class="adm-card-sub">Changes apply site-wide immediately after saving.</p>
          </div>
        </div>
        <div id="admin-settings-alert"></div>
        <form id="admin-settings-form" class="adm-settings-form">
          <div class="adm-settings-group is-highlight">
            <h3>User Upload Limits (Enforced Globally)</h3>
            <div class="form-grid-3">
              <div class="field">
                <label for="s-maxv">Max Vehicles per User</label>
                <input id="s-maxv" name="max_vehicles_per_user" type="number" min="1" max="100" class="input" value="${escapeHtml(s.max_vehicles_per_user || '3')}" />
              </div>
              <div class="field">
                <label for="s-maxh">Max Properties per User</label>
                <input id="s-maxh" name="max_houses_per_user" type="number" min="1" max="100" class="input" value="${escapeHtml(s.max_houses_per_user || '1')}" />
              </div>
              <div class="field">
                <label for="s-maxi">Max Images per Listing</label>
                <input id="s-maxi" name="max_images_per_listing" type="number" min="1" max="20" class="input" value="${escapeHtml(s.max_images_per_listing || '4')}" />
              </div>
            </div>
          </div>

          <div class="adm-settings-group">
            <h3>Branding &amp; Home Hero</h3>
            <div class="form-grid-2">
              <div class="field">
                <label>Site Name</label>
                <input name="site_name" class="input" value="${escapeHtml(s.site_name || '')}" />
              </div>
              <div class="field">
                <label>Tagline</label>
                <input name="site_tagline" class="input" value="${escapeHtml(s.site_tagline || '')}" />
              </div>
            </div>
            <div class="field">
              <label>Home Hero Title (SEO fallback)</label>
              <input name="hero_title" class="input" value="${escapeHtml(s.hero_title || '')}" />
            </div>
            <div class="field">
              <label>Home Hero Subtitle</label>
              <textarea name="hero_subtitle" class="textarea" style="min-height:70px;">${escapeHtml(s.hero_subtitle || '')}</textarea>
            </div>
            <div class="adm-hero-text-box">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                <strong style="font-size:13.5px;">Hero Card Overlay Text (Responsive — no cuts on any phone)</strong>
                <label class="checkbox-row" style="margin:0;font-size:12.5px;">
                  <input type="checkbox" name="hero_show_overlay_text" value="1" ${s.hero_show_overlay_text === '0' ? '' : 'checked'} />
                  Show text overlay on hero
                </label>
              </div>
              <div class="form-grid-3">
                <div class="field">
                  <label>Line 1 (Bold Display)</label>
                  <input name="hero_text_line1" class="input" maxlength="60" value="${escapeHtml(s.hero_text_line1 ?? 'RENT VEHICLES')}" placeholder="RENT VEHICLES" />
                </div>
                <div class="field">
                  <label>Line 2 (Bold Display)</label>
                  <input name="hero_text_line2" class="input" maxlength="60" value="${escapeHtml(s.hero_text_line2 ?? '& PROPERTIES')}" placeholder="& PROPERTIES" />
                </div>
                <div class="field">
                  <label>Line 3 (Subtitle)</label>
                  <input name="hero_text_line3" class="input" maxlength="60" value="${escapeHtml(s.hero_text_line3 ?? 'IN THIHARIYA & NEARBY')}" placeholder="IN THIHARIYA & NEARBY" />
                </div>
              </div>
              <div class="field">
                <label>Mobile Text Color</label>
                <select name="hero_mobile_text_theme" class="select">
                  <option value="dark" ${s.hero_mobile_text_theme === 'light' ? '' : 'selected'}>Black text (for light / yellow bg)</option>
                  <option value="light" ${s.hero_mobile_text_theme === 'light' ? 'selected' : ''}>White text (for dark bg)</option>
                </select>
                <div class="field-hint">Desktop hero uses the classic dark shade with white text.</div>
              </div>
              <div class="field-hint">Text stays crisp and scales smoothly across all phones and PCs while mobile background slides swipe behind it.</div>
            </div>
            <div class="field" style="margin-top:14px;">
              <label>Desktop Hero Banner Image (PC &amp; landscape tablets)</label>
              <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin-top:6px;">
                <div style="width:208px;height:117px;background:#141414;border:1px solid var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;">
                  <img id="s-hero-desktop-preview" src="${escapeHtml(s.hero_desktop_image || '/images/hero-banner.jpg')}" alt="Desktop hero preview" style="width:100%;height:100%;object-fit:cover;display:block;" />
                </div>
                <div style="flex:1;min-width:220px;display:flex;flex-direction:column;gap:8px;">
                  <input id="s-hero-desktop-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="input" style="padding:6px;" />
                  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                    <button type="button" class="btn btn-sm btn-dark" id="s-hero-desktop-upload-btn">Upload Desktop Image</button>
                    <button type="button" class="btn btn-sm btn-danger" id="s-hero-desktop-reset-btn" ${s.hero_desktop_image ? '' : 'hidden'}>Reset to Default</button>
                    <span class="adm-muted" id="s-hero-desktop-status">${s.hero_desktop_image ? 'Using custom uploaded image' : 'Using default built-in image'}</span>
                  </div>
                  <div class="field-hint">Recommended size: <strong>1600 &times; 900 px</strong> (16:9 ratio). Shows as a single image with dark shade for white text. JPG, PNG, WebP, or GIF, max 6 MB.</div>
                </div>
              </div>
            </div>
            <div class="field" style="margin-top:14px;">
              <label>Mobile Hero Background Slides (phones &le; 720px)</label>
              <div class="adm-hero-slides" id="s-hero-mobile-slides"></div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px;">
                <input id="s-hero-mobile-files" type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" class="input" style="padding:6px;flex:1;min-width:200px;" />
                <button type="button" class="btn btn-sm btn-dark" id="s-hero-mobile-upload-btn">Upload Slide(s)</button>
              </div>
              <div class="field-hint">Add up to 10 slides (<strong>1200 &times; 900 px</strong>, 4:3 recommended). Keep the left side bright/clean if using black text. Multiple slides auto-swipe every 4.2s.</div>
            </div>
          </div>

          <div class="adm-settings-group">
            <h3>Default Map Center</h3>
            <div class="form-grid-3">
              <div class="field">
                <label>Latitude</label>
                <input name="map_default_lat" type="number" step="0.000001" class="input" value="${escapeHtml(s.map_default_lat || '7.1260')}" />
              </div>
              <div class="field">
                <label>Longitude</label>
                <input name="map_default_lng" type="number" step="0.000001" class="input" value="${escapeHtml(s.map_default_lng || '80.0820')}" />
              </div>
              <div class="field">
                <label>Zoom Level</label>
                <input name="map_default_zoom" type="number" min="6" max="19" class="input" value="${escapeHtml(s.map_default_zoom || '13')}" />
              </div>
            </div>
          </div>

          <div class="adm-settings-group">
            <h3>Contact Details</h3>
            <div class="form-grid-2">
              <div class="field">
                <label>Contact Phone / WhatsApp</label>
                <input name="contact_phone" class="input" value="${escapeHtml(s.contact_phone || '')}" />
                <div class="field-hint">Also used as the WhatsApp number shown for NIC verification during signup.</div>
              </div>
              <div class="field">
                <label>Contact Email</label>
                <input name="contact_email" class="input" value="${escapeHtml(s.contact_email || '')}" />
              </div>
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label>Contact Address</label>
                <input name="contact_address" class="input" value="${escapeHtml(s.contact_address || '')}" />
              </div>
              <div class="field">
                <label>Support Hours</label>
                <input name="contact_hours" class="input" value="${escapeHtml(s.contact_hours || '')}" />
              </div>
            </div>
          </div>

          <div class="adm-settings-group">
            <h3>About Page Copy</h3>
            <div class="field">
              <label>Intro Paragraph</label>
              <textarea name="about_intro" class="textarea" style="min-height:70px;">${escapeHtml(s.about_intro || '')}</textarea>
            </div>
            <div class="field">
              <label>Body Content</label>
              <textarea name="about_body" class="textarea" style="min-height:92px;">${escapeHtml(s.about_body || '')}</textarea>
            </div>
          </div>

          <div class="adm-settings-footer">
            <button type="submit" class="btn btn-yellow btn-lg" id="adm-save-settings-btn">Save All Settings</button>
          </div>
        </form>
      </div>

      <div class="adm-card" style="margin-top:20px;">
        <div class="adm-card-head">
          <div>
            <h2>Admin Security &amp; Password</h2>
            <p class="adm-card-sub">Change your administrator login password. Other signed-in sessions will be logged out automatically.</p>
          </div>
        </div>
        <div id="admin-password-alert"></div>
        <form id="admin-password-form" class="adm-settings-form" autocomplete="off">
          <div class="adm-settings-group">
            <div class="form-grid-3">
              <div class="field">
                <label for="adm-cur-pw">Current Password</label>
                <input id="adm-cur-pw" name="current_password" type="password" class="input" required autocomplete="current-password" />
              </div>
              <div class="field">
                <label for="adm-new-pw">New Password</label>
                <input id="adm-new-pw" name="new_password" type="password" minlength="8" class="input" required autocomplete="new-password" />
              </div>
              <div class="field">
                <label for="adm-conf-pw">Confirm New Password</label>
                <input id="adm-conf-pw" name="confirm_password" type="password" minlength="8" class="input" required autocomplete="new-password" />
              </div>
            </div>
            <div class="field-hint">Use at least 8 characters. Keep your password private and do not share admin access.</div>
          </div>
          <div class="adm-settings-footer">
            <button type="submit" class="btn btn-dark" id="adm-save-pw-btn">Update Password</button>
          </div>
        </form>
      </div>
    `;

    document.getElementById('admin-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = await confirmAction({
        title: 'Save Site Settings',
        message: 'Apply these updated settings and upload limits across the entire site?',
        confirmText: 'Save Settings',
      });
      if (!ok) return;
      const alertEl = document.getElementById('admin-settings-alert');
      const saveBtn = document.getElementById('adm-save-settings-btn');
      if (saveBtn?.disabled) return;
      alertEl.innerHTML = '';
      const done = setButtonBusy(saveBtn, 'Saving...');
      try {
        const fd = new FormData(e.target);
        const payload = Object.fromEntries(fd.entries());
        payload.hero_show_overlay_text = e.target.querySelector('[name="hero_show_overlay_text"]')?.checked ? '1' : '0';
        await apiRequest('/api/admin/settings', {
          method: 'PUT',
          body: payload,
        });
        await refreshBootstrap();
        renderHeader();
        renderFooter();
        showAlert(alertEl, 'Settings saved and applied across the site.', 'success');
        toast('Site settings saved.');
      } catch (err) {
        showAlert(alertEl, err.message);
      } finally {
        done();
      }
    });

    const normalizeSlideObj = (item) => {
      if (typeof item === 'string' && item.trim()) {
        return { url: item.trim(), line1: '', line2: '', line3: '', show_text: null, theme: '' };
      }
      if (item && typeof item === 'object' && typeof item.url === 'string' && item.url.trim()) {
        return {
          url: item.url.trim(),
          line1: String(item.line1 || ''),
          line2: String(item.line2 || ''),
          line3: String(item.line3 || ''),
          show_text: item.show_text === true ? true : item.show_text === false ? false : null,
          theme: item.theme === 'dark' || item.theme === 'light' ? item.theme : '',
        };
      }
      return null;
    };

    const readSlidesFromSettings = (settingsObj, variant) => {
      const raw = settingsObj?.[`hero_${variant}_images`];
      let arr = [];
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) arr = parsed.map(normalizeSlideObj).filter(Boolean);
        } catch {
          arr = [];
        }
      }
      if (!arr.length && settingsObj?.[`hero_${variant}_image`]) {
        const single = normalizeSlideObj(settingsObj[`hero_${variant}_image`]);
        if (single) arr = [single];
      }
      return arr;
    };

    const bindHeroSlidesControl = ({ variant, prefix, defaultSrc, label }) => {
      const stripEl = document.getElementById(`${prefix}-slides`);
      const fileEl = document.getElementById(`${prefix}-files`);
      const uploadBtn = document.getElementById(`${prefix}-upload-btn`);
      const alertBox = document.getElementById('admin-settings-alert');
      let slides = readSlidesFromSettings(s, variant);

      const openSlideTextModal = (idx) => {
        const slide = slides[idx];
        if (!slide) return;
        const curShow = slide.show_text === true ? '1' : slide.show_text === false ? '0' : '';
        const defL1 = state.settings?.hero_text_line1 || 'RENT VEHICLES';
        const defL2 = state.settings?.hero_text_line2 || '& PROPERTIES';
        const defL3 = state.settings?.hero_text_line3 || 'IN THIHARIYA & NEARBY';
        openModal({
          title: `Edit ${label} Slide #${idx + 1} Text`,
          maxWidth: 480,
          bodyHtml: `
            <form id="slide-meta-form">
              <div style="margin-bottom:12px;background:#141414;border:1px solid var(--line);height:110px;overflow:hidden;">
                <img src="${escapeHtml(slide.url)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />
              </div>
              <div class="field">
                <label>Line 1 (Bold Display)</label>
                <input name="line1" class="input" maxlength="60" value="${escapeHtml(slide.line1 || '')}" placeholder="Default: ${escapeHtml(defL1)}" />
              </div>
              <div class="field">
                <label>Line 2 (Bold Display)</label>
                <input name="line2" class="input" maxlength="60" value="${escapeHtml(slide.line2 || '')}" placeholder="Default: ${escapeHtml(defL2)}" />
              </div>
              <div class="field">
                <label>Line 3 (Subtitle)</label>
                <input name="line3" class="input" maxlength="60" value="${escapeHtml(slide.line3 || '')}" placeholder="Default: ${escapeHtml(defL3)}" />
              </div>
              <div class="form-grid-2">
                <div class="field">
                  <label>Text Visibility</label>
                  <select name="show_text" class="select">
                    <option value="" ${curShow === '' ? 'selected' : ''}>Use global default</option>
                    <option value="1" ${curShow === '1' ? 'selected' : ''}>Show text on this slide</option>
                    <option value="0" ${curShow === '0' ? 'selected' : ''}>Hide text on this slide</option>
                  </select>
                </div>
                <div class="field">
                  <label>Text Color</label>
                  <select name="theme" class="select">
                    <option value="" ${!slide.theme ? 'selected' : ''}>Use global default</option>
                    <option value="dark" ${slide.theme === 'dark' ? 'selected' : ''}>Black text (light bg)</option>
                    <option value="light" ${slide.theme === 'light' ? 'selected' : ''}>White text (dark bg)</option>
                  </select>
                </div>
              </div>
              <div class="field-hint">Leave any text line blank to inherit the default hero text from Settings.</div>
            </form>
          `,
          footerHtml: `
            <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
            <button type="button" class="btn btn-yellow" id="save-slide-meta-btn">Save Slide Text</button>
          `,
          onMount: (backdrop) => {
            const form = backdrop.querySelector('#slide-meta-form');
            const saveBtn = backdrop.querySelector('#save-slide-meta-btn');
            saveBtn?.addEventListener('click', async () => {
              const fd = new FormData(form);
              const payload = {
                url: slide.url,
                line1: String(fd.get('line1') || '').trim(),
                line2: String(fd.get('line2') || '').trim(),
                line3: String(fd.get('line3') || '').trim(),
                show_text: String(fd.get('show_text') || ''),
                theme: String(fd.get('theme') || ''),
              };
              await runAction(saveBtn, async () => {
                const data = await apiRequest(`/api/admin/settings/hero-${variant}-images/meta`, {
                  method: 'PUT',
                  body: payload,
                });
                slides = (data.images || []).map(normalizeSlideObj).filter(Boolean);
                await refreshBootstrap();
                backdrop.remove();
                paint();
                showAlert(alertBox, `${label} slide #${idx + 1} text saved.`, 'success');
                toast('Slide text updated.');
              });
            });
          },
        });
      };

      const paint = () => {
        if (!stripEl) return;
        if (!slides.length) {
          stripEl.innerHTML = `
            <div class="adm-hero-slide is-default">
              <img src="${escapeHtml(defaultSrc)}" alt="Default ${escapeHtml(label)}" />
              <span class="adm-hero-slide-idx">Default</span>
            </div>
            <span class="adm-muted" style="font-size:12.5px;">Using built-in background. Upload 1 or more images to replace, add custom text per slide, or auto-swipe.</span>
          `;
          return;
        }
        stripEl.innerHTML = slides
          .map((slide, idx) => {
            const hasCustom = Boolean(slide.line1 || slide.line2 || slide.line3 || slide.theme);
            const tagHtml =
              slide.show_text === false
                ? `<span class="adm-hero-slide-tag is-hidden">Hidden</span>`
                : hasCustom
                ? `<span class="adm-hero-slide-tag">Custom</span>`
                : '';
            return `
            <div class="adm-hero-slide">
              <img src="${escapeHtml(slide.url)}" alt="${escapeHtml(label)} slide ${idx + 1}" />
              <span class="adm-hero-slide-idx">#${idx + 1}</span>
              ${tagHtml}
              <div class="adm-hero-slide-actions">
                <button type="button" class="is-text-btn" data-edit-slide="${idx}" title="Edit slide text">Text</button>
                <button type="button" data-mv-prev="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move left">&larr;</button>
                <button type="button" data-mv-next="${idx}" ${idx === slides.length - 1 ? 'disabled' : ''} title="Move right">&rarr;</button>
                <button type="button" data-rm-slide="${idx}" class="is-danger" title="Remove slide">&times;</button>
              </div>
            </div>
          `;
          })
          .join('');

        stripEl.querySelectorAll('[data-edit-slide]').forEach((b) => {
          b.addEventListener('click', () => openSlideTextModal(Number(b.dataset.editSlide)));
        });
        stripEl.querySelectorAll('[data-mv-prev]').forEach((b) => {
          b.addEventListener('click', async () => {
            const idx = Number(b.dataset.mvPrev);
            if (idx <= 0) return;
            const next = slides.slice();
            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
            await saveOrder(next.map((x) => x.url), b);
          });
        });
        stripEl.querySelectorAll('[data-mv-next]').forEach((b) => {
          b.addEventListener('click', async () => {
            const idx = Number(b.dataset.mvNext);
            if (idx >= slides.length - 1) return;
            const next = slides.slice();
            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
            await saveOrder(next.map((x) => x.url), b);
          });
        });
        stripEl.querySelectorAll('[data-rm-slide]').forEach((b) => {
          b.addEventListener('click', async () => {
            const idx = Number(b.dataset.rmSlide);
            const targetUrl = slides[idx]?.url;
            if (!targetUrl) return;
            const ok = await confirmAction({
              title: `Remove ${label} Slide`,
              message: `Delete slide #${idx + 1} from ${label.toLowerCase()}?`,
              confirmText: 'Delete Slide',
              danger: true,
            });
            if (!ok) return;
            alertBox.innerHTML = '';
            await runAction(b, async () => {
              const data = await apiRequest(`/api/admin/settings/hero-${variant}-images`, {
                method: 'DELETE',
                body: { url: targetUrl },
              });
              slides = (data.images || []).map(normalizeSlideObj).filter(Boolean);
              await refreshBootstrap();
              paint();
              showAlert(alertBox, `${label} slide removed.`, 'success');
              toast('Slide removed.');
            });
          });
        });
      };

      const saveOrder = async (nextUrls, triggerBtn) => {
        alertBox.innerHTML = '';
        await runAction(triggerBtn, async () => {
          const data = await apiRequest(`/api/admin/settings/hero-${variant}-images/order`, {
            method: 'PUT',
            body: { urls: nextUrls },
          });
          slides = (data.images || []).map(normalizeSlideObj).filter(Boolean);
          await refreshBootstrap();
          paint();
          toast('Slide order updated.');
        });
      };

      uploadBtn?.addEventListener('click', async () => {
        const files = Array.from(fileEl?.files || []);
        if (!files.length) {
          toast('Please select one or more image files first.', 'error');
          return;
        }
        const ok = await confirmAction({
          title: `Upload ${label} Slide${files.length > 1 ? 's' : ''}`,
          message: `Upload ${files.length} image${files.length > 1 ? 's' : ''} to ${label.toLowerCase()}?`,
          confirmText: 'Upload',
        });
        if (!ok) return;
        alertBox.innerHTML = '';
        await runAction(uploadBtn, async () => {
          const fd = new FormData();
          for (const f of files) fd.append('images', f);
          const data = await apiRequest(`/api/admin/settings/hero-${variant}-images`, {
            method: 'POST',
            body: fd,
          });
          slides = (data.images || []).map(normalizeSlideObj).filter(Boolean);
          fileEl.value = '';
          await refreshBootstrap();
          paint();
          showAlert(alertBox, `${files.length} ${label.toLowerCase()} slide${files.length > 1 ? 's' : ''} added.`, 'success');
          toast('Hero slides uploaded.');
          uploadBtn.disabled = false;
        });
      });

      paint();
    };

    const bindSingleHeroImageControl = ({ prefix, endpoint, defaultSrc, label }) => {
      const previewEl = document.getElementById(`${prefix}-preview`);
      const fileEl = document.getElementById(`${prefix}-file`);
      const uploadBtn = document.getElementById(`${prefix}-upload-btn`);
      const resetBtn = document.getElementById(`${prefix}-reset-btn`);
      const statusEl = document.getElementById(`${prefix}-status`);
      const alertBox = document.getElementById('admin-settings-alert');

      uploadBtn?.addEventListener('click', async () => {
        const file = fileEl?.files?.[0];
        if (!file) {
          toast('Please select an image file first.', 'error');
          return;
        }
        const ok = await confirmAction({
          title: `Upload ${label}`,
          message: `Replace the ${label.toLowerCase()} with "${file.name}"?`,
          confirmText: 'Upload',
        });
        if (!ok) return;
        alertBox.innerHTML = '';
        await runAction(uploadBtn, async () => {
          const fd = new FormData();
          fd.set('image', file);
          const data = await apiRequest(endpoint, { method: 'POST', body: fd });
          if (previewEl) previewEl.src = data.url || defaultSrc;
          if (resetBtn) resetBtn.hidden = false;
          if (statusEl) statusEl.textContent = 'Using custom uploaded image';
          fileEl.value = '';
          await refreshBootstrap();
          showAlert(alertBox, `${label} updated.`, 'success');
          toast(`${label} uploaded.`);
        });
      });

      resetBtn?.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: `Reset ${label}`,
          message: `Remove custom ${label.toLowerCase()} and restore the default image?`,
          confirmText: 'Reset',
          danger: true,
        });
        if (!ok) return;
        alertBox.innerHTML = '';
        await runAction(resetBtn, async () => {
          await apiRequest(endpoint, { method: 'DELETE' });
          if (previewEl) previewEl.src = defaultSrc;
          resetBtn.hidden = true;
          if (statusEl) statusEl.textContent = 'Using default built-in image';
          await refreshBootstrap();
          showAlert(alertBox, `${label} reset to default.`, 'success');
          toast('Restored default image.');
        });
      });
    };

    bindSingleHeroImageControl({
      prefix: 's-hero-desktop',
      endpoint: '/api/admin/settings/hero-desktop-image',
      defaultSrc: '/images/hero-banner.jpg',
      label: 'Desktop Hero Image',
    });

    bindHeroSlidesControl({
      variant: 'mobile',
      prefix: 's-hero-mobile',
      defaultSrc: '/images/hero-mobile-banner.jpg?v=14',
      label: 'Mobile Hero',
    });

    document.getElementById('admin-password-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const alertEl = document.getElementById('admin-password-alert');
      const saveBtn = document.getElementById('adm-save-pw-btn');
      const fd = new FormData(form);
      const current_password = String(fd.get('current_password') || '');
      const new_password = String(fd.get('new_password') || '');
      const confirm_password = String(fd.get('confirm_password') || '');
      alertEl.innerHTML = '';

      if (new_password.length < 8) {
        showAlert(alertEl, 'New password must be at least 8 characters.');
        return;
      }
      if (new_password !== confirm_password) {
        showAlert(alertEl, 'New password and confirmation do not match.');
        return;
      }
      const ok = await confirmAction({
        title: 'Change Admin Password',
        message: 'Update your admin password and sign out all other active sessions?',
        confirmText: 'Update Password',
      });
      if (!ok) return;

      await runAction(saveBtn, async () => {
        try {
          await apiRequest('/api/admin/password', {
            method: 'PUT',
            body: { current_password, new_password },
          });
          form.reset();
          showAlert(alertEl, 'Admin password updated securely.', 'success');
          toast('Password updated.');
        } catch (err) {
          showAlert(alertEl, err.message);
        }
      });
    });
  }

  // =========================================================
  // TAB: LISTINGS
  // =========================================================
  function getFilteredListings() {
    const q = listingQuery.trim().toLowerCase();
    return listings.filter((l) => {
      if (listingCatFilter !== 'all' && l.category !== listingCatFilter) return false;
      if (listingStatusFilter === 'featured' && !l.is_featured) return false;
      if (
        listingStatusFilter !== 'all' &&
        listingStatusFilter !== 'featured' &&
        l.status !== listingStatusFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${l.title} ${l.owner_shop_name || ''} ${l.owner_name || ''} ${l.area_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderListingsView(container) {
    const filtered = getFilteredListings();
    const vCount = listings.filter((l) => l.category === 'vehicle').length;
    const hCount = listings.filter((l) => l.category === 'house').length;
    const featCount = listings.filter((l) => l.is_featured).length;

    const listBody = container.querySelector('#adm-listings-body');
    const countEl = container.querySelector('#adm-listings-count');
    if (countEl) countEl.textContent = `${filtered.length} of ${listings.length}`;

    if (!listBody) return;
    if (!filtered.length) {
      listBody.innerHTML = `<div class="adm-empty">No listings match your current filter.</div>`;
      return;
    }

    const statusOptions = (current) =>
      ['active', 'rented', 'pending', 'hidden']
        .map((st) => `<option value="${st}" ${current === st ? 'selected' : ''}>${st}</option>`)
        .join('');

    listBody.innerHTML = `
      <div class="adm-desktop-only">
        <table class="adm-table">
          <thead>
            <tr>
              <th>Listing</th>
              <th>Owner &amp; Area</th>
              <th>Rate</th>
              <th>Status</th>
              <th>Featured</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (l) => `
              <tr>
                <td>
                  <div class="adm-item-cell">
                    ${
                      l.thumbnail
                        ? `<img class="adm-thumb" src="${escapeHtml(l.thumbnail)}" alt="" />`
                        : `<div class="adm-thumb adm-thumb-empty">No img</div>`
                    }
                    <div class="adm-item-meta">
                      <a href="/listings/${l.id}" data-link class="adm-item-title">${escapeHtml(l.title)}</a>
                      <div class="adm-item-sub">
                        <span class="badge ${l.category === 'vehicle' ? 'badge-dark' : 'badge-light'}">${l.category === 'vehicle' ? 'Vehicle' : 'Property'}</span>
                        <span class="adm-mono">${Number(l.lat).toFixed(4)}, ${Number(l.lng).toFixed(4)}</span>
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="adm-strong">${escapeHtml(l.owner_shop_name || l.owner_name)}</div>
                  <div class="adm-muted">${escapeHtml(l.area_name || '-')}</div>
                </td>
                <td class="adm-nowrap">
                  <div class="adm-price">Rs. ${formatPrice(l.price)}</div>
                  <div class="adm-muted">${formatUnit(l.price_unit)}</div>
                </td>
                <td>
                  <select class="select adm-select-sm" data-status-id="${l.id}">
                    ${statusOptions(l.status)}
                  </select>
                </td>
                <td>
                  <button type="button" class="btn btn-sm ${l.is_featured ? 'btn-yellow' : 'btn-outline'}" data-feat-id="${l.id}" data-feat-val="${l.is_featured ? '1' : '0'}">
                    ${l.is_featured ? 'Featured' : 'Set'}
                  </button>
                </td>
                <td>
                  <div class="adm-row-actions">
                    <button type="button" class="btn btn-sm btn-dark" data-coords-id="${l.id}">Pin</button>
                    <a href="/dashboard?edit=${l.id}" data-link class="btn btn-sm btn-outline">Edit</a>
                    <button type="button" class="btn btn-sm btn-danger" data-admin-del-listing="${l.id}" data-title="${escapeHtml(l.title)}">Delete</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="adm-mobile-only">
        ${filtered
          .map(
            (l) => `
          <div class="adm-m-card">
            <div class="adm-m-head">
              ${
                l.thumbnail
                  ? `<img class="adm-m-thumb" src="${escapeHtml(l.thumbnail)}" alt="" />`
                  : `<div class="adm-m-thumb adm-thumb-empty">No img</div>`
              }
              <div class="adm-m-info">
                <div class="adm-m-badges">
                  <span class="badge ${l.category === 'vehicle' ? 'badge-dark' : 'badge-light'}">${l.category === 'vehicle' ? 'Vehicle' : 'Property'}</span>
                  ${l.is_featured ? `<span class="badge badge-yellow">Featured</span>` : ''}
                </div>
                <a href="/listings/${l.id}" data-link class="adm-m-title">${escapeHtml(l.title)}</a>
                <div class="adm-m-price">Rs. ${formatPrice(l.price)} <span>${formatUnit(l.price_unit)}</span></div>
                <div class="adm-muted">${escapeHtml(l.owner_shop_name || l.owner_name)} | ${escapeHtml(l.area_name || '-')}</div>
              </div>
            </div>
            <div class="adm-m-controls">
              <select class="select adm-select-sm" data-status-id="${l.id}">
                ${statusOptions(l.status)}
              </select>
              <button type="button" class="btn btn-sm ${l.is_featured ? 'btn-yellow' : 'btn-outline'}" data-feat-id="${l.id}" data-feat-val="${l.is_featured ? '1' : '0'}">
                ${l.is_featured ? 'Featured' : 'Feature'}
              </button>
            </div>
            <div class="adm-m-actions">
              <button type="button" class="btn btn-sm btn-dark" data-coords-id="${l.id}">Map Pin</button>
              <a href="/dashboard?edit=${l.id}" data-link class="btn btn-sm btn-outline">Edit</a>
              <button type="button" class="btn btn-sm btn-danger" data-admin-del-listing="${l.id}" data-title="${escapeHtml(l.title)}">Delete</button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    // Bind listing controls
    listBody.querySelectorAll('[data-status-id]').forEach((sel) => {
      let prev = sel.value;
      sel.addEventListener('change', async () => {
        const next = sel.value;
        const ok = await confirmAction({
          title: 'Change Listing Status',
          message: `Change this listing status from "${prev}" to "${next}"?`,
          confirmText: 'Update Status',
          danger: next === 'hidden' || next === 'rented',
        });
        if (!ok) {
          sel.value = prev;
          return;
        }
        sel.disabled = true;
        try {
          await apiRequest(`/api/admin/listings/${sel.dataset.statusId}`, {
            method: 'PATCH',
            body: { status: next },
          });
          const item = listings.find((x) => x.id === Number(sel.dataset.statusId));
          if (item) item.status = next;
          prev = next;
          toast('Status updated.');
          await syncOverviewCounts();
          renderListingsView(container);
        } catch (err) {
          sel.value = prev;
          sel.disabled = false;
          toast(err.message, 'error');
        }
      });
    });

    listBody.querySelectorAll('[data-feat-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.featVal !== '1';
        const ok = await confirmAction({
          title: next ? 'Feature Listing' : 'Remove Featured',
          message: next
            ? 'Show this listing in Featured sections on the Home page?'
            : 'Remove this listing from Featured sections?',
          confirmText: next ? 'Feature' : 'Remove',
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/listings/${btn.dataset.featId}`, {
            method: 'PATCH',
            body: { is_featured: next },
          });
          const item = listings.find((x) => x.id === Number(btn.dataset.featId));
          if (item) item.is_featured = next;
          toast(next ? 'Marked as featured.' : 'Removed from featured.');
          renderListingsTab(container, true);
        });
      });
    });

    listBody.querySelectorAll('[data-coords-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = listings.find((x) => x.id === Number(btn.dataset.coordsId));
        if (!item) return;
        openCoordsModal(item, () => renderListingsTab(container));
      });
    });

    listBody.querySelectorAll('[data-admin-del-listing]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const title = btn.dataset.title || 'this listing';
        const ok = await confirmAction({
          title: 'Delete Listing',
          message: `Permanently delete "${title}" and all of its photos?`,
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/listings/${btn.dataset.adminDelListing}`, { method: 'DELETE' });
          toast('Listing deleted.');
          await syncOverviewCounts();
          renderListingsTab(container);
        });
      });
    });

    // Update filter pill counts
    const pillAll = container.querySelector('[data-lcat="all"]');
    const pillV = container.querySelector('[data-lcat="vehicle"]');
    const pillH = container.querySelector('[data-lcat="house"]');
    if (pillAll) pillAll.textContent = `All (${listings.length})`;
    if (pillV) pillV.textContent = `Vehicles (${vCount})`;
    if (pillH) pillH.textContent = `Properties (${hCount})`;
    const stOpt = container.querySelector('[data-lstatus-feat]');
    if (stOpt) stOpt.textContent = `Featured (${featCount})`;
  }

  async function renderListingsTab(container, reuseData = false, isStale = () => false) {
    if (!reuseData) {
      const res = await apiRequest('/api/admin/listings');
      if (isStale()) return;
      listings = res.listings || [];
    }

    container.innerHTML = `
      <div class="adm-card">
        <div class="adm-card-head">
          <div>
            <h2>Listings &amp; Map Coordinates</h2>
            <p class="adm-card-sub">Showing <span id="adm-listings-count">${listings.length}</span> listings across all accounts.</p>
          </div>
          <a href="/dashboard?tab=new" data-link class="btn btn-yellow btn-sm">+ Add Listing</a>
        </div>

        <div class="adm-toolbar">
          <div class="adm-pill-row">
            <button type="button" class="adm-pill ${listingCatFilter === 'all' ? 'active' : ''}" data-lcat="all">All</button>
            <button type="button" class="adm-pill ${listingCatFilter === 'vehicle' ? 'active' : ''}" data-lcat="vehicle">Vehicles</button>
            <button type="button" class="adm-pill ${listingCatFilter === 'house' ? 'active' : ''}" data-lcat="house">Properties</button>
          </div>
          <div class="adm-toolbar-right">
            <input type="search" id="adm-listing-search" class="input adm-search" placeholder="Search title, owner, area..." value="${escapeHtml(listingQuery)}" />
            <select id="adm-listing-status" class="select adm-select-sm">
              <option value="all" ${listingStatusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
              <option value="active" ${listingStatusFilter === 'active' ? 'selected' : ''}>Active</option>
              <option value="rented" ${listingStatusFilter === 'rented' ? 'selected' : ''}>Rented</option>
              <option value="pending" ${listingStatusFilter === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="hidden" ${listingStatusFilter === 'hidden' ? 'selected' : ''}>Hidden</option>
              <option value="featured" data-lstatus-feat ${listingStatusFilter === 'featured' ? 'selected' : ''}>Featured</option>
            </select>
          </div>
        </div>

        <div id="adm-listings-body"></div>
      </div>
    `;

    container.querySelectorAll('[data-lcat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        listingCatFilter = btn.dataset.lcat;
        container.querySelectorAll('[data-lcat]').forEach((b) => b.classList.toggle('active', b === btn));
        renderListingsView(container);
      });
    });

    container.querySelector('#adm-listing-search').addEventListener('input', (e) => {
      listingQuery = e.target.value;
      renderListingsView(container);
    });

    container.querySelector('#adm-listing-status').addEventListener('change', (e) => {
      listingStatusFilter = e.target.value;
      renderListingsView(container);
    });

    renderListingsView(container);
  }

  // =========================================================
  // TAB: USERS & RENTALS
  // =========================================================
  function getFilteredUsers() {
    const q = userQuery.trim().toLowerCase();
    return users.filter((u) => {
      const appr = u.approval_status || 'approved';
      if (userFilter === 'pending' && appr !== 'pending') return false;
      if (userFilter === 'denied' && appr !== 'denied') return false;
      if (userFilter === 'suspended' && u.status !== 'suspended') return false;
      if (userFilter === 'featured' && !u.is_featured_shop) return false;
      if (userFilter === 'verified' && !u.is_verified) return false;
      if (userFilter === 'vehicle' && u.account_type !== 'vehicle') return false;
      if (userFilter === 'house' && u.account_type !== 'house') return false;
      if (q) {
        const hay = `${u.name || ''} ${u.shop_name || ''} ${u.email || ''} ${u.phone || ''} ${u.nic_number || ''} ${u.area_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderUsersView(container) {
    const filtered = getFilteredUsers();
    const listBody = container.querySelector('#adm-users-body');
    const countEl = container.querySelector('#adm-users-count');
    if (countEl) countEl.textContent = `${filtered.length} of ${users.length}`;
    if (!listBody) return;

    if (!filtered.length) {
      listBody.innerHTML = `<div class="adm-empty">No accounts match your current filter.</div>`;
      return;
    }

    const apprBadgeHtml = (appr) => {
      if (appr === 'pending') return `<span class="badge badge-yellow">Pending</span>`;
      if (appr === 'denied') return `<span class="badge badge-rented">Denied</span>`;
      return `<span class="badge badge-green">Approved</span>`;
    };

    const actionButtonsHtml = (u, appr) => {
      if (u.id === state.user.id) {
        return `<span class="adm-muted" style="font-size:12px;">Your admin account</span>`;
      }
      return `
        ${
          appr !== 'approved'
            ? `<button type="button" class="btn btn-sm btn-yellow" data-appr-user="${u.id}" data-appr="approved" data-name="${escapeHtml(u.shop_name || u.name)}">Approve</button>`
            : ''
        }
        ${
          appr !== 'denied'
            ? `<button type="button" class="btn btn-sm btn-danger" data-appr-user="${u.id}" data-appr="denied" data-name="${escapeHtml(u.shop_name || u.name)}">${appr === 'pending' ? 'Deny' : 'Revoke'}</button>`
            : ''
        }
        ${
          appr === 'approved'
            ? `<button type="button" class="btn btn-sm btn-outline" data-toggle-status="${u.id}" data-val="${u.status}">${u.status === 'active' ? 'Suspend' : 'Activate'}</button>`
            : ''
        }
        <button type="button" class="btn btn-sm btn-outline adm-btn-remove" data-del-user="${u.id}" data-name="${escapeHtml(u.shop_name || u.name)}">Remove</button>
      `;
    };

    listBody.innerHTML = `
      <div class="adm-desktop-only">
        <table class="adm-table adm-users-table">
          <thead>
            <tr>
              <th>Account</th>
              <th>Category &amp; Quota</th>
              <th>Flags</th>
              <th>Access</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((u) => {
                const appr = u.approval_status || 'approved';
                return `
                  <tr class="${appr === 'pending' ? 'adm-row-pending' : ''}">
                    <td>
                      <div class="adm-item-cell">
                        ${
                          u.avatar_url
                            ? `<img class="user-menu-avatar" src="${escapeHtml(u.avatar_url)}" alt="" />`
                            : `<span class="user-menu-avatar">${escapeHtml(initials(u.name))}</span>`
                        }
                        <div class="adm-item-meta">
                          <a href="/users/${u.id}" data-link class="adm-item-title adm-title-verified">
                            <span>${escapeHtml(u.shop_name || u.name)}</span>
                            ${u.is_verified ? icon.verifiedTick : ''}
                          </a>
                          <div class="adm-muted">${escapeHtml(u.email)}</div>
                          ${u.nic_number ? `<div class="adm-muted" style="font-weight:700;color:var(--ink);">NIC: ${escapeHtml(u.nic_number)}</div>` : ''}
                          <div class="adm-item-sub">
                            <span class="badge ${u.role === 'admin' ? 'badge-dark' : 'badge-light'}">${escapeHtml(u.role)}</span>
                            <span class="adm-muted">${escapeHtml(u.area_name || 'No area')}${u.phone ? ` | ${escapeHtml(u.phone)}` : ''}</span>
                          </div>
                          <div class="adm-item-sub">
                            <span class="adm-mono">${u.lat !== null && u.lat !== undefined && u.lat !== '' && u.lng !== null && u.lng !== undefined && u.lng !== '' ? `${Number(u.lat).toFixed(4)}, ${Number(u.lng).toFixed(4)}` : 'No pin set'}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <select class="select adm-select-sm" style="width:100%;margin-bottom:6px;" data-account-type="${u.id}">
                        <option value="vehicle" ${(u.account_type || 'both') === 'vehicle' ? 'selected' : ''}>Vehicles</option>
                        <option value="house" ${(u.account_type || 'both') === 'house' ? 'selected' : ''}>Properties</option>
                        <option value="both" ${(u.account_type || 'both') === 'both' ? 'selected' : ''}>Both</option>
                      </select>
                      <div class="adm-muted" style="margin-bottom:6px;font-weight:600;">${u.vehicle_count} V | ${u.house_count} H</div>
                      <div class="adm-quota-inline">
                        <input type="number" min="0" class="input" data-uv-id="${u.id}" value="${u.max_vehicles_override ?? ''}" placeholder="V:${state.limits.globalMaxVehicles}" title="Max vehicles override" />
                        <input type="number" min="0" class="input" data-uh-id="${u.id}" value="${u.max_houses_override ?? ''}" placeholder="P:${state.limits.globalMaxHouses}" title="Max properties override" />
                        <button type="button" class="btn btn-sm btn-outline" data-save-quota="${u.id}">Set</button>
                      </div>
                    </td>
                    <td>
                      <div class="adm-flag-stack">
                        <button type="button" class="adm-flag-btn ${u.is_featured_shop ? 'is-yellow' : ''}" data-toggle-fshop="${u.id}" data-val="${u.is_featured_shop ? '1' : '0'}">${u.is_featured_shop ? 'Featured: On' : 'Featured: Off'}</button>
                        <button type="button" class="adm-flag-btn ${u.is_verified ? 'is-verified' : ''}" data-toggle-verified="${u.id}" data-val="${u.is_verified ? '1' : '0'}">${u.is_verified ? 'Verified' : 'Verify'}</button>
                        <button type="button" class="adm-flag-btn" data-user-coords-id="${u.id}">Edit Pin</button>
                      </div>
                    </td>
                    <td>
                      <div class="adm-access-stack">
                        ${apprBadgeHtml(appr)}
                        <span class="badge ${u.status === 'active' ? 'badge-green' : 'badge-rented'}">${escapeHtml(u.status)}</span>
                      </div>
                    </td>
                    <td>
                      <div class="adm-row-actions adm-user-actions">
                        ${actionButtonsHtml(u, appr)}
                      </div>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="adm-mobile-only">
        ${filtered
          .map((u) => {
            const appr = u.approval_status || 'approved';
            return `
              <div class="adm-m-card ${appr === 'pending' ? 'adm-row-pending' : ''}">
                <div class="adm-m-user-head">
                  ${
                    u.avatar_url
                      ? `<img class="user-menu-avatar" src="${escapeHtml(u.avatar_url)}" alt="" />`
                      : `<span class="user-menu-avatar">${escapeHtml(initials(u.name))}</span>`
                  }
                  <div class="adm-m-info">
                    <a href="/users/${u.id}" data-link class="adm-m-title adm-title-verified">
                      <span>${escapeHtml(u.shop_name || u.name)}</span>
                      ${u.is_verified ? icon.verifiedTick : ''}
                    </a>
                    <div class="adm-muted">${escapeHtml(u.email)}</div>
                    ${u.nic_number ? `<div class="adm-muted" style="font-weight:700;color:var(--ink);">NIC: ${escapeHtml(u.nic_number)}</div>` : ''}
                    <div class="adm-muted">${escapeHtml(u.area_name || 'No area')}${u.phone ? ` | ${escapeHtml(u.phone)}` : ''} | ${u.vehicle_count} V | ${u.house_count} H</div>
                    <div class="adm-mono" style="margin-top:2px;">${u.lat !== null && u.lat !== undefined && u.lat !== '' && u.lng !== null && u.lng !== undefined && u.lng !== '' ? `${Number(u.lat).toFixed(4)}, ${Number(u.lng).toFixed(4)}` : 'No pin set'}</div>
                  </div>
                </div>

                <div class="adm-m-badges">
                  <span class="badge ${u.role === 'admin' ? 'badge-dark' : 'badge-light'}">${escapeHtml(u.role)}</span>
                  ${apprBadgeHtml(appr)}
                  <span class="badge ${u.status === 'active' ? 'badge-green' : 'badge-rented'}">${escapeHtml(u.status)}</span>
                </div>

                <div class="adm-m-user-grid">
                  <select class="select adm-select-sm" data-account-type="${u.id}">
                    <option value="vehicle" ${(u.account_type || 'both') === 'vehicle' ? 'selected' : ''}>Vehicles</option>
                    <option value="house" ${(u.account_type || 'both') === 'house' ? 'selected' : ''}>Properties</option>
                    <option value="both" ${(u.account_type || 'both') === 'both' ? 'selected' : ''}>Both</option>
                  </select>
                  <div class="adm-quota-inline">
                    <input type="number" min="0" class="input" data-uv-id="${u.id}" value="${u.max_vehicles_override ?? ''}" placeholder="V:${state.limits.globalMaxVehicles}" />
                    <input type="number" min="0" class="input" data-uh-id="${u.id}" value="${u.max_houses_override ?? ''}" placeholder="P:${state.limits.globalMaxHouses}" />
                    <button type="button" class="btn btn-sm btn-outline" data-save-quota="${u.id}">Set</button>
                  </div>
                </div>

                <div class="adm-m-flags">
                  <button type="button" class="adm-flag-btn ${u.is_featured_shop ? 'is-yellow' : ''}" data-toggle-fshop="${u.id}" data-val="${u.is_featured_shop ? '1' : '0'}">${u.is_featured_shop ? 'Featured: On' : 'Featured: Off'}</button>
                  <button type="button" class="adm-flag-btn ${u.is_verified ? 'is-verified' : ''}" data-toggle-verified="${u.id}" data-val="${u.is_verified ? '1' : '0'}">${u.is_verified ? 'Verified' : 'Verify'}</button>
                  <button type="button" class="adm-flag-btn" data-user-coords-id="${u.id}">Edit Pin</button>
                </div>

                <div class="adm-m-actions adm-m-wrap">
                  ${actionButtonsHtml(u, appr)}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    const reloadUsers = async () => {
      await syncOverviewCounts();
      await renderUsersTab(container);
    };

    listBody.querySelectorAll('[data-account-type]').forEach((sel) => {
      let prev = sel.value;
      sel.addEventListener('change', async () => {
        const next = sel.value;
        const ok = await confirmAction({
          title: 'Change Account Type',
          message: `Change this user's allowed listing category from "${prev}" to "${next}"?`,
          confirmText: 'Update Type',
        });
        if (!ok) {
          sel.value = prev;
          return;
        }
        try {
          sel.disabled = true;
          await apiRequest(`/api/admin/users/${sel.dataset.accountType}`, {
            method: 'PATCH',
            body: { account_type: next },
          });
          const u = users.find((x) => x.id === Number(sel.dataset.accountType));
          if (u) u.account_type = next;
          prev = next;
          toast('Account category updated.');
        } catch (err) {
          sel.value = prev;
          toast(err.message, 'error');
        } finally {
          sel.disabled = false;
        }
      });
    });

    listBody.querySelectorAll('[data-save-quota]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.saveQuota;
        const row = btn.closest('tr, .adm-m-card');
        const mv = row.querySelector(`[data-uv-id="${id}"]`).value;
        const mh = row.querySelector(`[data-uh-id="${id}"]`).value;
        const ok = await confirmAction({
          title: 'Update Upload Quota',
          message: `Save quota override (Vehicles: ${mv || 'default'}, Properties: ${mh || 'default'})?`,
          confirmText: 'Save Quota',
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/users/${id}`, {
            method: 'PATCH',
            body: { max_vehicles_override: mv, max_houses_override: mh },
          });
          const u = users.find((x) => x.id === Number(id));
          if (u) {
            u.max_vehicles_override = mv === '' ? null : Number(mv);
            u.max_houses_override = mh === '' ? null : Number(mh);
          }
          toast('User quota updated.');
          btn.disabled = false;
        });
      });
    });

    listBody.querySelectorAll('[data-user-coords-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.id === Number(btn.dataset.userCoordsId));
        if (!u) return;
        openUserCoordsModal(u, reloadUsers);
      });
    });

    listBody.querySelectorAll('[data-toggle-fshop]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.val !== '1';
        const ok = await confirmAction({
          title: next ? 'Add to Featured Rentals' : 'Remove Featured Rental',
          message: next
            ? 'Show this account in Featured Rentals on the Home page?'
            : 'Remove this account from Featured Rentals?',
          confirmText: next ? 'Feature' : 'Remove',
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/users/${btn.dataset.toggleFshop}`, {
            method: 'PATCH',
            body: { is_featured_shop: next },
          });
          toast('Updated Featured Rental status.');
          await reloadUsers();
        });
      });
    });

    listBody.querySelectorAll('[data-toggle-verified]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.val !== '1';
        const ok = await confirmAction({
          title: next ? 'Verify Account' : 'Remove Verification',
          message: next
            ? 'Grant the red verified badge to this rental account?'
            : 'Remove the red verified badge from this account?',
          confirmText: next ? 'Verify' : 'Remove',
          danger: !next,
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/users/${btn.dataset.toggleVerified}`, {
            method: 'PATCH',
            body: { is_verified: next },
          });
          toast(next ? 'Rental marked as verified.' : 'Verification removed.');
          await reloadUsers();
        });
      });
    });

    listBody.querySelectorAll('[data-appr-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.appr;
        const uName = btn.dataset.name || 'this user';
        const isApprove = next === 'approved';
        const ok = await confirmAction({
          title: isApprove ? 'Approve Account' : 'Deny Account',
          message: isApprove
            ? `Approve "${uName}" so they can sign in and post listings?`
            : `Deny "${uName}"? Their active sessions will be signed out and listings hidden from public view.`,
          confirmText: isApprove ? 'Approve' : 'Deny',
          danger: !isApprove,
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/users/${btn.dataset.apprUser}`, {
            method: 'PATCH',
            body: { approval_status: next },
          });
          toast(isApprove ? 'Account approved.' : 'Account denied.');
          await reloadUsers();
        });
      });
    });

    listBody.querySelectorAll('[data-toggle-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.val === 'active' ? 'suspended' : 'active';
        const ok = await confirmAction({
          title: next === 'suspended' ? 'Suspend Account' : 'Activate Account',
          message:
            next === 'suspended'
              ? 'Suspend this account? They will be signed out immediately and hidden publicly.'
              : 'Re-activate this account so they can sign in again?',
          confirmText: next === 'suspended' ? 'Suspend' : 'Activate',
          danger: next === 'suspended',
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/users/${btn.dataset.toggleStatus}`, {
            method: 'PATCH',
            body: { status: next },
          });
          toast(`User ${next}.`);
          await reloadUsers();
        });
      });
    });

    listBody.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const uName = btn.dataset.name || 'this user';
        const ok = await confirmAction({
          title: 'Remove Account Permanently',
          message: `Permanently delete "${uName}" and ALL of their listings and photos? This cannot be undone.`,
          confirmText: 'Remove Permanently',
          danger: true,
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/users/${btn.dataset.delUser}`, { method: 'DELETE' });
          toast('User removed.');
          await reloadUsers();
        });
      });
    });
  }

  async function renderUsersTab(container, isStale = () => false) {
    const res = await apiRequest('/api/admin/users');
    if (isStale()) return;
    users = res.users || [];

    const cnt = {
      all: users.length,
      pending: users.filter((u) => (u.approval_status || 'approved') === 'pending').length,
      featured: users.filter((u) => u.is_featured_shop).length,
      verified: users.filter((u) => u.is_verified).length,
      vehicle: users.filter((u) => u.account_type === 'vehicle').length,
      house: users.filter((u) => u.account_type === 'house').length,
      denied: users.filter((u) => u.approval_status === 'denied').length,
      suspended: users.filter((u) => u.status === 'suspended').length,
    };

    const filters = [
      ['all', `All (${cnt.all})`],
      ['pending', `Pending (${cnt.pending})`],
      ['featured', `Featured (${cnt.featured})`],
      ['verified', `Verified (${cnt.verified})`],
      ['vehicle', `Vehicles (${cnt.vehicle})`],
      ['house', `Properties (${cnt.house})`],
      ['denied', `Denied (${cnt.denied})`],
      ['suspended', `Suspended (${cnt.suspended})`],
    ];

    container.innerHTML = `
      <div class="adm-card">
        <div class="adm-card-head">
          <div>
            <h2>Users &amp; Featured Rentals</h2>
            <p class="adm-card-sub">Showing <span id="adm-users-count">${users.length}</span> accounts. Leave quota inputs blank to use global defaults (${state.limits.globalMaxVehicles} V | ${state.limits.globalMaxHouses} P).</p>
          </div>
        </div>

        <div class="adm-toolbar">
          <div class="adm-pill-row">
            ${filters
              .map(
                ([k, label]) => `
              <button type="button" class="adm-pill ${userFilter === k ? 'active' : ''} ${k === 'pending' && cnt.pending > 0 ? 'has-alert' : ''}" data-ufilter="${k}">${label}</button>
            `
              )
              .join('')}
          </div>
          <div class="adm-toolbar-right">
            <input type="search" id="adm-user-search" class="input adm-search" placeholder="Search name, shop, email, area..." value="${escapeHtml(userQuery)}" />
          </div>
        </div>

        <div id="adm-users-body"></div>
      </div>
    `;

    container.querySelectorAll('[data-ufilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        userFilter = btn.dataset.ufilter;
        container.querySelectorAll('[data-ufilter]').forEach((b) => b.classList.toggle('active', b === btn));
        renderUsersView(container);
      });
    });

    container.querySelector('#adm-user-search').addEventListener('input', (e) => {
      userQuery = e.target.value;
      renderUsersView(container);
    });

    renderUsersView(container);
  }

  // =========================================================
  // TAB: LOCATIONS
  // =========================================================
  async function renderLocationsTab(container, isStale = () => false) {
    const loc = await apiRequest('/api/locations');
    if (isStale()) return;
    state.locations = loc;
    const { provinces, districts, areas } = loc;

    container.innerHTML = `
      <div class="adm-card">
        <div class="adm-card-head">
          <div>
            <h2>Areas &amp; Map Centers (${areas.length})</h2>
            <p class="adm-card-sub">Towns renters can pick when filtering or creating listings.</p>
          </div>
        </div>
        <form id="add-area-form" class="adm-loc-form adm-loc-area">
          <select name="district_id" class="select" required>
            ${districts.map((d) => `<option value="${d.id}">${escapeHtml(d.name)} (${escapeHtml(d.province_name)})</option>`).join('')}
          </select>
          <input name="name" class="input" placeholder="Area name" required />
          <input name="lat" type="number" step="0.000001" class="input" placeholder="Lat (7.126)" />
          <input name="lng" type="number" step="0.000001" class="input" placeholder="Lng (80.070)" />
          <button type="submit" class="btn btn-yellow btn-sm">+ Add Area</button>
        </form>
        <div class="adm-loc-list">
          ${areas
            .map(
              (a) => `
            <div class="adm-loc-row adm-loc-area-row">
              <div class="adm-loc-field">
                <span class="adm-loc-label">District</span>
                <select class="select adm-select-sm" data-area-dist="${a.id}">
                  ${districts.map((d) => `<option value="${d.id}" ${d.id === a.district_id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
                </select>
              </div>
              <div class="adm-loc-field">
                <span class="adm-loc-label">Area Name</span>
                <input class="input adm-input-sm" data-area-name="${a.id}" value="${escapeHtml(a.name)}" />
              </div>
              <div class="adm-loc-field">
                <span class="adm-loc-label">Lat</span>
                <input class="input adm-input-sm" type="number" step="0.000001" data-area-lat="${a.id}" value="${a.lat ?? ''}" />
              </div>
              <div class="adm-loc-field">
                <span class="adm-loc-label">Lng</span>
                <input class="input adm-input-sm" type="number" step="0.000001" data-area-lng="${a.id}" value="${a.lng ?? ''}" />
              </div>
              <div class="adm-loc-count"><span class="badge badge-light">${a.listing_count || 0} listings</span></div>
              <div class="adm-row-actions">
                <button type="button" class="btn btn-sm btn-outline" data-save-area="${a.id}">Save</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-area="${a.id}" data-name="${escapeHtml(a.name)}">Delete</button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="adm-card">
        <div class="adm-card-head">
          <h2>Districts (${districts.length})</h2>
        </div>
        <form id="add-district-form" class="adm-loc-form adm-loc-dist">
          <select name="province_id" class="select" required>
            ${provinces.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
          </select>
          <input name="name" class="input" placeholder="New district name" required />
          <button type="submit" class="btn btn-yellow btn-sm">+ Add District</button>
        </form>
        <div class="adm-loc-list">
          ${districts
            .map(
              (d) => `
            <div class="adm-loc-row adm-loc-dist-row">
              <div class="adm-loc-field">
                <span class="adm-loc-label">Province</span>
                <select class="select adm-select-sm" data-dist-prov="${d.id}">
                  ${provinces.map((p) => `<option value="${p.id}" ${p.id === d.province_id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                </select>
              </div>
              <div class="adm-loc-field">
                <span class="adm-loc-label">District</span>
                <input class="input adm-input-sm" data-dist-name="${d.id}" value="${escapeHtml(d.name)}" />
              </div>
              <div class="adm-row-actions">
                <button type="button" class="btn btn-sm btn-outline" data-save-dist="${d.id}">Save</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-dist="${d.id}" data-name="${escapeHtml(d.name)}">Delete</button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="adm-card">
        <div class="adm-card-head">
          <h2>Provinces (${provinces.length})</h2>
        </div>
        <form id="add-province-form" class="adm-loc-form adm-loc-prov">
          <input name="name" class="input" placeholder="New province name" required />
          <button type="submit" class="btn btn-yellow btn-sm">+ Add Province</button>
        </form>
        <div class="adm-loc-list">
          ${provinces
            .map(
              (p) => `
            <div class="adm-loc-row adm-loc-prov-row">
              <div class="adm-loc-id">#${p.id}</div>
              <div class="adm-loc-field">
                <span class="adm-loc-label">Province Name</span>
                <input class="input adm-input-sm" data-prov-name="${p.id}" value="${escapeHtml(p.name)}" />
              </div>
              <div class="adm-row-actions">
                <button type="button" class="btn btn-sm btn-outline" data-save-prov="${p.id}">Rename</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-prov="${p.id}" data-name="${escapeHtml(p.name)}">Delete</button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    const syncLoc = async () => {
      await refreshBootstrap();
      renderFooter();
      await renderLocationsTab(container);
    };

    document.getElementById('add-province-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = String(new FormData(e.target).get('name') || '').trim();
      if (!name) {
        toast('Province name is required.', 'error');
        return;
      }
      const ok = await confirmAction({
        title: 'Add Province',
        message: `Add new province "${name}"?`,
        confirmText: 'Add Province',
      });
      if (!ok) return;
      const submitBtn = e.submitter || e.target.querySelector('button[type="submit"]');
      await runAction(submitBtn, async () => {
        await apiRequest('/api/admin/provinces', { method: 'POST', body: { name } });
        toast('Province added.');
        await syncLoc();
      });
    });

    container.querySelectorAll('[data-save-prov]').forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.dataset.saveProv;
        const name = String(container.querySelector(`[data-prov-name="${id}"]`).value || '').trim();
        if (!name) {
          toast('Province name cannot be empty.', 'error');
          return;
        }
        const ok = await confirmAction({
          title: 'Rename Province',
          message: `Rename this province to "${name}"?`,
          confirmText: 'Save',
        });
        if (!ok) return;
        await runAction(b, async () => {
          await apiRequest(`/api/admin/provinces/${id}`, { method: 'PUT', body: { name } });
          toast('Province updated.');
          await syncLoc();
        });
      })
    );

    container.querySelectorAll('[data-del-prov]').forEach((b) =>
      b.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: 'Delete Province',
          message: `Delete "${b.dataset.name}" and all of its districts and areas?`,
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await runAction(b, async () => {
          await apiRequest(`/api/admin/provinces/${b.dataset.delProv}`, { method: 'DELETE' });
          toast('Province deleted.');
          await syncLoc();
        });
      })
    );

    document.getElementById('add-district-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      if (!name) {
        toast('District name is required.', 'error');
        return;
      }
      const ok = await confirmAction({
        title: 'Add District',
        message: `Add new district "${name}"?`,
        confirmText: 'Add District',
      });
      if (!ok) return;
      const submitBtn = e.submitter || e.target.querySelector('button[type="submit"]');
      await runAction(submitBtn, async () => {
        await apiRequest('/api/admin/districts', {
          method: 'POST',
          body: { province_id: fd.get('province_id'), name },
        });
        toast('District added.');
        await syncLoc();
      });
    });

    container.querySelectorAll('[data-save-dist]').forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.dataset.saveDist;
        const name = String(container.querySelector(`[data-dist-name="${id}"]`).value || '').trim();
        if (!name) {
          toast('District name cannot be empty.', 'error');
          return;
        }
        const ok = await confirmAction({
          title: 'Update District',
          message: `Save changes to district "${name}"?`,
          confirmText: 'Save',
        });
        if (!ok) return;
        await runAction(b, async () => {
          await apiRequest(`/api/admin/districts/${id}`, {
            method: 'PUT',
            body: {
              province_id: container.querySelector(`[data-dist-prov="${id}"]`).value,
              name,
            },
          });
          toast('District updated.');
          await syncLoc();
        });
      })
    );

    container.querySelectorAll('[data-del-dist]').forEach((b) =>
      b.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: 'Delete District',
          message: `Delete "${b.dataset.name}" and all of its areas?`,
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await runAction(b, async () => {
          await apiRequest(`/api/admin/districts/${b.dataset.delDist}`, { method: 'DELETE' });
          toast('District deleted.');
          await syncLoc();
        });
      })
    );

    document.getElementById('add-area-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      const latRaw = String(fd.get('lat') || '').trim();
      const lngRaw = String(fd.get('lng') || '').trim();
      if (!name) {
        toast('Area name is required.', 'error');
        return;
      }
      if (latRaw && (!Number.isFinite(Number(latRaw)) || Number(latRaw) < -90 || Number(latRaw) > 90)) {
        toast('Latitude must be between -90 and 90.', 'error');
        return;
      }
      if (lngRaw && (!Number.isFinite(Number(lngRaw)) || Number(lngRaw) < -180 || Number(lngRaw) > 180)) {
        toast('Longitude must be between -180 and 180.', 'error');
        return;
      }
      const ok = await confirmAction({
        title: 'Add Area',
        message: `Add new area "${name}"?`,
        confirmText: 'Add Area',
      });
      if (!ok) return;
      const submitBtn = e.submitter || e.target.querySelector('button[type="submit"]');
      await runAction(submitBtn, async () => {
        await apiRequest('/api/admin/areas', {
          method: 'POST',
          body: { ...Object.fromEntries(fd.entries()), name },
        });
        toast('Area added.');
        await syncLoc();
      });
    });

    container.querySelectorAll('[data-save-area]').forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.dataset.saveArea;
        const name = String(container.querySelector(`[data-area-name="${id}"]`).value || '').trim();
        const latRaw = String(container.querySelector(`[data-area-lat="${id}"]`).value || '').trim();
        const lngRaw = String(container.querySelector(`[data-area-lng="${id}"]`).value || '').trim();
        if (!name) {
          toast('Area name cannot be empty.', 'error');
          return;
        }
        if (latRaw && (!Number.isFinite(Number(latRaw)) || Number(latRaw) < -90 || Number(latRaw) > 90)) {
          toast('Latitude must be between -90 and 90.', 'error');
          return;
        }
        if (lngRaw && (!Number.isFinite(Number(lngRaw)) || Number(lngRaw) < -180 || Number(lngRaw) > 180)) {
          toast('Longitude must be between -180 and 180.', 'error');
          return;
        }
        const ok = await confirmAction({
          title: 'Update Area',
          message: `Save changes to area "${name}"?`,
          confirmText: 'Save',
        });
        if (!ok) return;
        await runAction(b, async () => {
          await apiRequest(`/api/admin/areas/${id}`, {
            method: 'PUT',
            body: {
              district_id: container.querySelector(`[data-area-dist="${id}"]`).value,
              name,
              lat: latRaw,
              lng: lngRaw,
            },
          });
          toast('Area updated.');
          await syncLoc();
        });
      })
    );

    container.querySelectorAll('[data-del-area]').forEach((b) =>
      b.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: 'Delete Area',
          message: `Delete area "${b.dataset.name}"?`,
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await runAction(b, async () => {
          await apiRequest(`/api/admin/areas/${b.dataset.delArea}`, { method: 'DELETE' });
          toast('Area deleted.');
          await syncLoc();
        });
      })
    );
  }

  // =========================================================
  // TAB: AD BANNERS
  // =========================================================
  async function renderBannersTab(container, isStale = () => false) {
    const res = await apiRequest('/api/admin/banners');
    if (isStale()) return;
    banners = res.banners || [];

    const slotLabel = (slot) => {
      if (slot === 'hero-side') return 'Hero Right (Swipe)';
      if (slot === 'after-hero') return 'After Hero';
      if (slot === 'after-featured-shops') return 'After Featured Rentals';
      if (slot === 'after-featured-listings') return 'After Featured Listings';
      return slot;
    };

    container.innerHTML = `
      <div class="adm-card">
        <div class="adm-card-head">
          <div>
            <h2>Home Ad Banners (${banners.length})</h2>
            <p class="adm-card-sub">Hero: 5 slots on PC (2 Hero Right + 3 After Hero) — extras auto-swipe the right-most 3 slots on PC and 3/page on mobile. After Featured Vehicles: 3 in 1 row on PC (extras auto-swipe) and 2/page on mobile.</p>
          </div>
          <button type="button" class="btn btn-yellow btn-sm" id="add-banner-btn">+ Add Banner</button>
        </div>

        ${
          !banners.length
            ? `<div class="adm-empty">No banners yet. Click <strong>+ Add Banner</strong> to create one.</div>`
            : `
          <div class="adm-banner-list">
            ${banners
              .map(
                (b) => `
              <div class="adm-banner-row ${b.is_active ? '' : 'is-inactive'}">
                <div class="adm-banner-preview theme-${escapeHtml(b.theme || 'dark')}">
                  ${
                    b.image_url || b.mobile_image_url
                      ? `<img src="${escapeHtml(b.image_url || b.mobile_image_url)}" alt="" />`
                      : `<span>${escapeHtml(b.theme || 'dark')}</span>`
                  }
                </div>
                <div class="adm-banner-info">
                  <div class="adm-m-badges">
                    <span class="badge badge-dark">${escapeHtml(slotLabel(b.slot))}</span>
                    <span class="badge badge-light">${escapeHtml(b.theme || 'dark')}</span>
                    <span class="badge ${b.is_active ? 'badge-green' : 'badge-hidden'}">${b.is_active ? 'Active' : 'Off'}</span>
                    ${b.image_url ? `<span class="badge badge-light">PC img</span>` : ''}
                    ${b.mobile_image_url ? `<span class="badge badge-light">Mobile img</span>` : ''}
                    <span class="adm-muted">Order: ${b.sort_order ?? 0}</span>
                  </div>
                  <div class="adm-item-title">${escapeHtml(b.title)}</div>
                  <div class="adm-muted">${escapeHtml(b.subtitle || 'No subtitle')}${b.link_url ? ` | ${escapeHtml(b.link_url)}` : ''}</div>
                </div>
                <div class="adm-row-actions">
                  <button type="button" class="btn btn-sm ${b.is_active ? 'btn-outline' : 'btn-yellow'}" data-toggle-banner="${b.id}" data-active="${b.is_active ? '1' : '0'}">${b.is_active ? 'Hide' : 'Show'}</button>
                  <button type="button" class="btn btn-sm btn-dark" data-edit-banner="${b.id}">Edit</button>
                  <button type="button" class="btn btn-sm btn-danger" data-del-banner="${b.id}" data-title="${escapeHtml(b.title)}">Delete</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        `
        }
      </div>
    `;

    document.getElementById('add-banner-btn').addEventListener('click', () =>
      openBannerModal(null, async () => {
        await syncOverviewCounts();
        renderBannersTab(container);
      })
    );

    container.querySelectorAll('[data-edit-banner]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const b = banners.find((x) => x.id === Number(btn.dataset.editBanner));
        if (b) {
          openBannerModal(b, async () => {
            await syncOverviewCounts();
            renderBannersTab(container);
          });
        }
      })
    );

    container.querySelectorAll('[data-toggle-banner]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const nextActive = btn.dataset.active !== '1';
        const ok = await confirmAction({
          title: nextActive ? 'Show Banner' : 'Hide Banner',
          message: nextActive ? 'Make this banner visible on the Home page?' : 'Hide this banner from the Home page?',
          confirmText: nextActive ? 'Show' : 'Hide',
        });
        if (!ok) return;
        await runAction(btn, async () => {
          const fd = new FormData();
          fd.set('is_active', nextActive ? '1' : '0');
          await apiRequest(`/api/admin/banners/${btn.dataset.toggleBanner}`, { method: 'PUT', body: fd });
          toast(nextActive ? 'Banner enabled.' : 'Banner hidden.');
          await syncOverviewCounts();
          await renderBannersTab(container);
        });
      })
    );

    container.querySelectorAll('[data-del-banner]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: 'Delete Banner',
          message: `Permanently delete "${btn.dataset.title || 'this banner'}"?`,
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/banners/${btn.dataset.delBanner}`, { method: 'DELETE' });
          toast('Banner deleted.');
          await syncOverviewCounts();
          await renderBannersTab(container);
        });
      })
    );
  }

  // =========================================================
  // TAB: MESSAGES
  // =========================================================
  function getFilteredMessages() {
    return messages.filter((m) => {
      if (msgFilter === 'unread') return !m.is_read;
      if (msgFilter === 'approval') return m.subject === 'New Account Approval';
      if (msgFilter === 'verification') {
        return m.subject === 'Shop Verification Request' || m.subject === 'Rental Verification Request';
      }
      if (msgFilter === 'general') {
        return (
          m.subject !== 'New Account Approval' &&
          m.subject !== 'Shop Verification Request' &&
          m.subject !== 'Rental Verification Request'
        );
      }
      return true;
    });
  }

  function renderMessagesView(container) {
    const filtered = getFilteredMessages();
    const listBody = container.querySelector('#adm-messages-body');
    if (!listBody) return;

    if (!filtered.length) {
      listBody.innerHTML = `<div class="adm-empty">No messages in this view.</div>`;
      return;
    }

    listBody.innerHTML = `
      <div class="adm-msg-list">
        ${filtered
          .map((m) => {
            const isVer =
              m.subject === 'Shop Verification Request' || m.subject === 'Rental Verification Request';
            const isAppr = m.subject === 'New Account Approval';
            const topicBadge = isVer
              ? `<span class="badge badge-verified">Rental Verification</span>`
              : isAppr
              ? `<span class="badge badge-yellow">Account Approval</span>`
              : `<span class="badge badge-light">${escapeHtml(m.subject || 'General')}</span>`;
            return `
              <article class="adm-msg-card ${m.is_read ? '' : 'is-unread'}">
                <div class="adm-msg-head">
                  <div class="adm-msg-from">
                    <div class="adm-m-badges">
                      ${topicBadge}
                      ${m.is_read ? '' : `<span class="badge badge-dark">Unread</span>`}
                    </div>
                    <strong>${escapeHtml(m.name)}</strong>
                    <div class="adm-msg-contact">
                      ${m.phone ? `<a href="tel:${escapeHtml(m.phone)}">${escapeHtml(m.phone)}</a>` : ''}
                      ${m.email ? `<a href="mailto:${escapeHtml(m.email)}">${escapeHtml(m.email)}</a>` : ''}
                    </div>
                  </div>
                  <div class="adm-msg-date">${escapeHtml((m.created_at || '').slice(0, 16).replace('T', ' '))}</div>
                </div>
                <p class="adm-msg-body">${escapeHtml(m.message)}</p>
                <div class="adm-msg-actions">
                  ${
                    isAppr
                      ? `<button type="button" class="btn btn-sm btn-yellow" data-msg-jump="pending">Review in Users</button>`
                      : isVer
                      ? `<button type="button" class="btn btn-sm btn-dark" data-msg-jump="all">Open Users</button>`
                      : ''
                  }
                  <button type="button" class="btn btn-sm btn-outline" data-mark-msg="${m.id}" data-read="${m.is_read ? '1' : '0'}">${m.is_read ? 'Mark Unread' : 'Mark Read'}</button>
                  <button type="button" class="btn btn-sm btn-danger" data-del-msg="${m.id}">Delete</button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    listBody.querySelectorAll('[data-msg-jump]').forEach((btn) =>
      btn.addEventListener('click', () => switchTab('users', { userFilter: btn.dataset.msgJump }))
    );

    listBody.querySelectorAll('[data-mark-msg]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const nextRead = btn.dataset.read !== '1';
        const ok = await confirmAction({
          title: nextRead ? 'Mark Message Read' : 'Mark Message Unread',
          message: nextRead ? 'Mark this message as read?' : 'Mark this message as unread?',
          confirmText: 'Confirm',
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/messages/${btn.dataset.markMsg}`, {
            method: 'PATCH',
            body: { is_read: nextRead },
          });
          await syncOverviewCounts();
          await renderMessagesTab(container);
        });
      })
    );

    listBody.querySelectorAll('[data-del-msg]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: 'Delete Message',
          message: 'Permanently delete this message?',
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/messages/${btn.dataset.delMsg}`, { method: 'DELETE' });
          toast('Message deleted.');
          await syncOverviewCounts();
          await renderMessagesTab(container);
        });
      })
    );
  }

  async function renderMessagesTab(container, isStale = () => false) {
    const res = await apiRequest('/api/admin/messages');
    if (isStale()) return;
    messages = res.messages || [];

    const cnt = {
      all: messages.length,
      unread: messages.filter((m) => !m.is_read).length,
      approval: messages.filter((m) => m.subject === 'New Account Approval').length,
      verification: messages.filter(
        (m) => m.subject === 'Shop Verification Request' || m.subject === 'Rental Verification Request'
      ).length,
      general: messages.filter(
        (m) =>
          m.subject !== 'New Account Approval' &&
          m.subject !== 'Shop Verification Request' &&
          m.subject !== 'Rental Verification Request'
      ).length,
    };

    const filters = [
      ['all', `All (${cnt.all})`],
      ['unread', `Unread (${cnt.unread})`],
      ['approval', `Approvals (${cnt.approval})`],
      ['verification', `Verifications (${cnt.verification})`],
      ['general', `General (${cnt.general})`],
    ];

    container.innerHTML = `
      <div class="adm-card">
        <div class="adm-card-head">
          <div>
            <h2>Messages &amp; Requests (${messages.length})</h2>
            <p class="adm-card-sub">Submissions from Contact Us, new signups, and verification requests.</p>
          </div>
        </div>

        <div class="adm-toolbar">
          <div class="adm-pill-row">
            ${filters
              .map(
                ([k, label]) => `
              <button type="button" class="adm-pill ${msgFilter === k ? 'active' : ''} ${k === 'unread' && cnt.unread > 0 ? 'has-alert' : ''}" data-mfilter="${k}">${label}</button>
            `
              )
              .join('')}
          </div>
        </div>

        <div id="adm-messages-body"></div>
      </div>
    `;

    container.querySelectorAll('[data-mfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        msgFilter = btn.dataset.mfilter;
        container.querySelectorAll('[data-mfilter]').forEach((b) => b.classList.toggle('active', b === btn));
        renderMessagesView(container);
      });
    });

    renderMessagesView(container);
  }

  // =========================================================
  // MODALS
  // =========================================================
  function openUserCoordsModal(user, onSaved) {
    const defLat =
      user.lat !== null && user.lat !== undefined && user.lat !== '' && Number.isFinite(Number(user.lat))
        ? Number(user.lat)
        : Number(state.settings?.map_default_lat || 7.1265);
    const defLng =
      user.lng !== null && user.lng !== undefined && user.lng !== '' && Number.isFinite(Number(user.lng))
        ? Number(user.lng)
        : Number(state.settings?.map_default_lng || 80.0706);
    const label = user.shop_name || user.name || `Account #${user.id}`;

    openModal({
      title: `Rental Coordinates: ${label}`,
      bodyHtml: `
        <form id="user-coords-form">
          <div class="field">
            <label>Google Map Link (Optional)</label>
            <input name="google_map_url" id="ucm-gmap" type="url" class="input" value="${escapeHtml(user.google_map_url || '')}" placeholder="https://www.google.com/maps/@7.1265,80.0706,15z" />
            <div class="field-hint">Pasting a Google Maps URL auto-fills Latitude and Longitude below.</div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Latitude *</label>
              <input name="lat" id="ucm-lat" type="number" step="0.000001" class="input" value="${escapeHtml(defLat)}" required />
            </div>
            <div class="field">
              <label>Longitude *</label>
              <input name="lng" id="ucm-lng" type="number" step="0.000001" class="input" value="${escapeHtml(defLng)}" required />
            </div>
          </div>
          <div class="field-hint">Drag the pin or click anywhere on the map to correct this rental's location. All of their <strong>vehicle</strong> listings will sync to these coordinates automatically.</div>
          <div id="ucm-map" class="picker-map"></div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-yellow" id="ucm-save-btn">Save Coordinates</button>
      `,
      onMount: (backdrop) => {
        const gmapInput = backdrop.querySelector('#ucm-gmap');
        const latInput = backdrop.querySelector('#ucm-lat');
        const lngInput = backdrop.querySelector('#ucm-lng');
        const picker = initPickerMap(backdrop.querySelector('#ucm-map'), {
          lat: defLat,
          lng: defLng,
          zoom: 15,
          category: user.account_type === 'house' ? 'house' : 'vehicle',
          onChange: (la, ln) => {
            latInput.value = la;
            lngInput.value = ln;
          },
        });
        gmapInput?.addEventListener('input', (e) => {
          const coords = extractCoordsFromMapUrl(e.target.value);
          if (coords) {
            latInput.value = coords.lat;
            lngInput.value = coords.lng;
            picker?.setPosition(coords.lat, coords.lng, 15);
          }
        });
        latInput?.addEventListener('change', () => picker?.setPosition(latInput.value, lngInput.value));
        lngInput?.addEventListener('change', () => picker?.setPosition(latInput.value, lngInput.value));

        const saveBtn = backdrop.querySelector('#ucm-save-btn');
        saveBtn?.addEventListener('click', async () => {
          const la = Number(latInput.value);
          const ln = Number(lngInput.value);
          if (!Number.isFinite(la) || la < -90 || la > 90 || !Number.isFinite(ln) || ln < -180 || ln > 180) {
            toast('Please enter valid Latitude and Longitude values.', 'error');
            return;
          }
          const ok = await confirmAction({
            title: 'Save Rental Coordinates',
            message: `Update pin coordinates for "${label}" (and sync any vehicle listings)?`,
            confirmText: 'Save Coordinates',
          });
          if (!ok) return;
          await runAction(saveBtn, async () => {
            await apiRequest(`/api/admin/users/${user.id}`, {
              method: 'PATCH',
              body: {
                google_map_url: String(gmapInput.value || '').trim(),
                lat: la,
                lng: ln,
              },
            });
            toast('Rental coordinates updated.');
            closeModal();
            onSaved();
          });
        });
      },
    });
  }

  function openCoordsModal(listing, onSaved) {
    const areas = state.locations.areas || [];
    const districts = state.locations.districts || [];
    const provinces = state.locations.provinces || [];

    openModal({
      title: `Map Pin: ${listing.title}`,
      bodyHtml: `
        <form id="coords-form">
          <div class="form-grid-3">
            <div class="field">
              <label>Province</label>
              <select name="province_id" class="select">
                ${provinces.map((p) => `<option value="${p.id}" ${p.id === listing.province_id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>District</label>
              <select name="district_id" class="select">
                ${districts.map((d) => `<option value="${d.id}" ${d.id === listing.district_id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>Area</label>
              <select name="area_id" id="cm-area" class="select">
                ${areas.map((a) => `<option value="${a.id}" data-lat="${a.lat || ''}" data-lng="${a.lng || ''}" ${a.id === listing.area_id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field">
            <label>Address / Landmark</label>
            <input name="address_line" class="input" value="${escapeHtml(listing.address_line || '')}" />
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Latitude</label>
              <input name="lat" id="cm-lat" type="number" step="0.000001" class="input" value="${listing.lat}" required />
            </div>
            <div class="field">
              <label>Longitude</label>
              <input name="lng" id="cm-lng" type="number" step="0.000001" class="input" value="${listing.lng}" required />
            </div>
          </div>
          <div class="field-hint">Drag the pin or click anywhere on the map to adjust coordinates precisely.</div>
          <div id="cm-map" class="picker-map"></div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-yellow" id="cm-save-btn">Save Coordinates</button>
      `,
      onMount: (backdrop) => {
        const provSel = backdrop.querySelector('[name="province_id"]');
        const distSel = backdrop.querySelector('[name="district_id"]');
        const areaSel = backdrop.querySelector('#cm-area');
        const latInput = backdrop.querySelector('#cm-lat');
        const lngInput = backdrop.querySelector('#cm-lng');

        const populateDistricts = (provId, keepDistId = null) => {
          const list = districts.filter((d) => !provId || d.province_id === Number(provId));
          const opts = list.length ? list : districts;
          distSel.innerHTML = opts
            .map((d) => `<option value="${d.id}" ${d.id === Number(keepDistId) ? 'selected' : ''}>${escapeHtml(d.name)}</option>`)
            .join('');
          if (!keepDistId || !opts.some((d) => d.id === Number(keepDistId))) {
            distSel.value = opts[0] ? String(opts[0].id) : '';
          }
        };

        const populateAreas = (distId, keepAreaId = null) => {
          const list = areas.filter((a) => !distId || a.district_id === Number(distId));
          const opts = list.length ? list : areas;
          areaSel.innerHTML = opts
            .map((a) => `<option value="${a.id}" data-dist="${a.district_id}" data-prov="${a.province_id}" data-lat="${a.lat || ''}" data-lng="${a.lng || ''}" ${a.id === Number(keepAreaId) ? 'selected' : ''}>${escapeHtml(a.name)}</option>`)
            .join('');
          if (!keepAreaId || !opts.some((a) => a.id === Number(keepAreaId))) {
            areaSel.value = opts[0] ? String(opts[0].id) : '';
          }
        };

        const initialArea = areas.find((a) => a.id === Number(listing.area_id));
        const initDistId = initialArea?.district_id || listing.district_id || districts[0]?.id;
        const initProvId = initialArea?.province_id || listing.province_id || districts.find((d) => d.id === Number(initDistId))?.province_id;
        if (initProvId) provSel.value = String(initProvId);
        populateDistricts(provSel.value, initDistId);
        populateAreas(distSel.value, listing.area_id);

        const picker = initPickerMap(backdrop.querySelector('#cm-map'), {
          lat: listing.lat,
          lng: listing.lng,
          zoom: 15,
          category: listing.category,
          onChange: (la, ln) => {
            latInput.value = la;
            lngInput.value = ln;
          },
        });
        latInput.addEventListener('change', () => picker?.setPosition(latInput.value, lngInput.value));
        lngInput.addEventListener('change', () => picker?.setPosition(latInput.value, lngInput.value));

        const jumpToSelectedArea = () => {
          const opt = areaSel.selectedOptions[0];
          if (opt && opt.dataset.lat && opt.dataset.lng) {
            latInput.value = opt.dataset.lat;
            lngInput.value = opt.dataset.lng;
            picker?.setPosition(opt.dataset.lat, opt.dataset.lng, 14);
          }
        };

        provSel.addEventListener('change', () => {
          populateDistricts(provSel.value);
          populateAreas(distSel.value);
          jumpToSelectedArea();
        });
        distSel.addEventListener('change', () => {
          populateAreas(distSel.value);
          jumpToSelectedArea();
        });
        areaSel.addEventListener('change', () => {
          const opt = areaSel.selectedOptions[0];
          if (opt?.dataset.prov) provSel.value = opt.dataset.prov;
          if (opt?.dataset.dist) {
            populateDistricts(provSel.value, opt.dataset.dist);
            populateAreas(opt.dataset.dist, areaSel.value);
          }
          jumpToSelectedArea();
        });
        const saveBtn = backdrop.querySelector('#cm-save-btn');
        saveBtn.addEventListener('click', async () => {
          const fd = new FormData(backdrop.querySelector('#coords-form'));
          const ok = await confirmAction({
            title: 'Save Map Coordinates',
            message: `Update pin coordinates for "${listing.title}"?`,
            confirmText: 'Save Coordinates',
          });
          if (!ok) return;
          await runAction(saveBtn, async () => {
            await apiRequest(`/api/admin/listings/${listing.id}`, {
              method: 'PATCH',
              body: {
                province_id: fd.get('province_id'),
                district_id: fd.get('district_id'),
                area_id: fd.get('area_id'),
                address_line: fd.get('address_line'),
                lat: Number(fd.get('lat')),
                lng: Number(fd.get('lng')),
              },
            });
            toast('Map coordinates updated.');
            closeModal();
            onSaved();
          });
        });
      },
    });
  }

  function openBannerModal(banner, onSaved) {
    const isEdit = Boolean(banner);
    const b = banner || {};
    openModal({
      title: isEdit ? 'Edit Ad Banner' : 'Add Ad Banner',
      bodyHtml: `
        <form id="banner-form">
          <div class="form-grid-3">
            <div class="field">
              <label>Slot</label>
              <select name="slot" class="select">
                <option value="hero-side" ${b.slot === 'hero-side' ? 'selected' : ''}>Hero Right (Swipe)</option>
                <option value="after-hero" ${b.slot === 'after-hero' ? 'selected' : ''}>After Hero</option>
                <option value="after-featured-shops" ${b.slot === 'after-featured-shops' ? 'selected' : ''}>After Featured Rentals</option>
                <option value="after-featured-listings" ${b.slot === 'after-featured-listings' ? 'selected' : ''}>After Featured Listings</option>
              </select>
            </div>
            <div class="field">
              <label>Color Theme</label>
              <select name="theme" class="select">
                <option value="yellow" ${b.theme === 'yellow' ? 'selected' : ''}>Yellow</option>
                <option value="dark" ${b.theme === 'dark' ? 'selected' : ''}>Black</option>
                <option value="light" ${b.theme === 'light' ? 'selected' : ''}>White / Light</option>
              </select>
            </div>
            <div class="field">
              <label>Sort Order</label>
              <input name="sort_order" type="number" class="input" value="${escapeHtml(b.sort_order ?? 0)}" />
            </div>
          </div>
          <div class="field">
            <label>Headline *</label>
            <input name="title" class="input" required value="${escapeHtml(b.title || '')}" />
          </div>
          <div class="field">
            <label>Subtitle</label>
            <input name="subtitle" class="input" value="${escapeHtml(b.subtitle || '')}" />
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Button Text</label>
              <input name="cta_text" class="input" value="${escapeHtml(b.cta_text || '')}" placeholder="Learn More" />
            </div>
            <div class="field">
              <label>Link URL</label>
              <input name="link_url" class="input" value="${escapeHtml(b.link_url || '/contact')}" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Desktop Ad Image (PC &amp; tablet)</label>
              <div class="adm-banner-modal-preview" id="bm-desktop-preview-wrap" ${b.image_url ? '' : 'hidden'}>
                <img id="bm-desktop-preview" src="${escapeHtml(b.image_url || '')}" alt="Desktop banner preview" />
              </div>
              <input id="bm-desktop-file" name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="input" style="padding:6px;" />
              <div class="field-hint" id="bm-desktop-hint"></div>
              ${
                b.image_url
                  ? `<label class="checkbox-row" style="margin-top:6px;"><input type="checkbox" name="remove_image" value="1" /> Remove current desktop image</label>`
                  : ''
              }
            </div>
            <div class="field">
              <label>Mobile Ad Image (phones &le; 720px)</label>
              <div class="adm-banner-modal-preview" id="bm-mobile-preview-wrap" ${b.mobile_image_url ? '' : 'hidden'}>
                <img id="bm-mobile-preview" src="${escapeHtml(b.mobile_image_url || '')}" alt="Mobile banner preview" />
              </div>
              <input id="bm-mobile-file" name="mobile_image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="input" style="padding:6px;" />
              <div class="field-hint" id="bm-mobile-hint"></div>
              ${
                b.mobile_image_url
                  ? `<label class="checkbox-row" style="margin-top:6px;"><input type="checkbox" name="remove_mobile_image" value="1" /> Remove current mobile image</label>`
                  : ''
              }
            </div>
          </div>
          <div class="field-hint" style="margin-top:-6px;margin-bottom:10px;">If you only upload one image, it is used on both desktop and mobile. JPG, PNG, WebP, or GIF, max 6 MB.</div>
          <div class="field">
            <label class="checkbox-row">
              <input type="checkbox" name="is_active" value="1" ${b.is_active !== false ? 'checked' : ''} />
              Active (visible on Home page)
            </label>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-yellow" id="banner-save-btn">${isEdit ? 'Save Banner' : 'Create Banner'}</button>
      `,
      onMount: (backdrop) => {
        const slotHints = {
          'hero-side': {
            desktop: 'Recommended: 1200 × 675 px (16:9 ratio, min 800 × 450 px).',
            mobile: 'Recommended: 900 × 450 px (2:1 ratio, displays at 170px height).',
          },
          'after-hero': {
            desktop: 'Recommended: 1200 × 600 px (2:1 ratio, min 800 × 400 px).',
            mobile: 'Recommended: 900 × 450 px (2:1 ratio, displays at 170px height).',
          },
          'after-featured-shops': {
            desktop: 'Recommended: 1400 × 240 px (full-width banner, 240px tall).',
            mobile: 'Recommended: 900 × 450 px (2:1 ratio, displays at 170px height).',
          },
          'after-featured-listings': {
            desktop: 'Recommended: 1200 × 600 px (2:1 ratio, min 800 × 400 px).',
            mobile: 'Recommended: 900 × 450 px (2:1 ratio, displays at 170px height).',
          },
        };
        const slotSelect = backdrop.querySelector('[name="slot"]');
        const desktopHint = backdrop.querySelector('#bm-desktop-hint');
        const mobileHint = backdrop.querySelector('#bm-mobile-hint');
        const syncHints = () => {
          const h = slotHints[slotSelect?.value] || slotHints['after-hero'];
          if (desktopHint) desktopHint.textContent = h.desktop;
          if (mobileHint) mobileHint.textContent = h.mobile;
        };
        syncHints();
        slotSelect?.addEventListener('change', syncHints);

        const bindPreview = (fileSel, wrapSel, imgSel) => {
          const fileEl = backdrop.querySelector(fileSel);
          const wrapEl = backdrop.querySelector(wrapSel);
          const imgEl = backdrop.querySelector(imgSel);
          fileEl?.addEventListener('change', () => {
            const file = fileEl.files?.[0];
            if (!file) return;
            const objUrl = URL.createObjectURL(file);
            imgEl.src = objUrl;
            imgEl.onload = () => URL.revokeObjectURL(objUrl);
            wrapEl.hidden = false;
          });
        };
        bindPreview('#bm-desktop-file', '#bm-desktop-preview-wrap', '#bm-desktop-preview');
        bindPreview('#bm-mobile-file', '#bm-mobile-preview-wrap', '#bm-mobile-preview');

        const saveBtn = backdrop.querySelector('#banner-save-btn');
        saveBtn.addEventListener('click', async () => {
          const form = backdrop.querySelector('#banner-form');
          const fd = new FormData(form);
          const title = String(fd.get('title') || '').trim();
          if (!title) {
            toast('Headline is required.', 'error');
            form.querySelector('[name="title"]')?.focus();
            return;
          }
          if (!form.querySelector('[name="is_active"]').checked) fd.set('is_active', '0');
          const ok = await confirmAction({
            title: isEdit ? 'Save Banner Changes' : 'Create Banner',
            message: isEdit ? `Save changes to "${title}"?` : `Create ad banner "${title}"?`,
            confirmText: isEdit ? 'Save Banner' : 'Create Banner',
          });
          if (!ok) return;
          await runAction(saveBtn, async () => {
            await apiRequest(isEdit ? `/api/admin/banners/${b.id}` : '/api/admin/banners', {
              method: isEdit ? 'PUT' : 'POST',
              body: fd,
            });
            toast(isEdit ? 'Banner updated.' : 'Banner created.');
            closeModal();
            onSaved();
          });
        });
      },
    });
  }

  // =========================================================
  // ROUTER
  // =========================================================
  async function renderTabContent(container) {
    const seq = ++tabRenderSeq;
    const isStale = () => seq !== tabRenderSeq;
    const targetTab = activeTab;
    container.innerHTML = spinnerHtml('Loading...');
    try {
      if (targetTab === 'overview') return await renderOverviewTab(container, isStale);
      if (targetTab === 'settings') return await renderSettingsTab(container, isStale);
      if (targetTab === 'listings') return await renderListingsTab(container, false, isStale);
      if (targetTab === 'users') return await renderUsersTab(container, isStale);
      if (targetTab === 'locations') return await renderLocationsTab(container, isStale);
      if (targetTab === 'banners') return await renderBannersTab(container, isStale);
      if (targetTab === 'messages') return await renderMessagesTab(container, isStale);
    } catch (err) {
      if (isStale()) return;
      container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message || 'Failed to load section.')}</div>`;
    }
  }

  function drawShell() {
    const adminName = state.user.name || 'Administrator';
    const adminEmail = state.user.email || '';
    const adminInitial = initials(adminName).slice(0, 1);
    const navIcons = {
      overview: uiIcon('dashboard', 18),
      users: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
      listings: uiIcon('list', 19),
      messages: uiIcon('chat', 18),
      locations: uiIcon('location', 19),
      banners: uiIcon('photo', 18),
      settings: uiIcon('settings', 18),
      external: uiIcon('browser', 18),
      logout: uiIcon('logout', 18),
      bell: `<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 22a2.2 2.2 0 0 0 2.15-1.75h-4.3A2.2 2.2 0 0 0 12 22Zm6.5-6v-5c0-3.1-1.64-5.64-4.5-6.32V4a2 2 0 0 0-4 0v.68C7.13 5.36 5.5 7.92 5.5 11v5l-2 2v1h17v-1l-2-2Z"/></svg>`,
      menu: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`,
    };

    root.innerHTML = `
      <div class="adm-shell">
        <div class="adm-side-backdrop" id="adm-side-backdrop"></div>
        <aside class="adm-sidebar" aria-label="Admin navigation">
          <div class="adm-sidebar-brand">
            <a href="/admin" data-link class="adm-brand-link" aria-label="Thihariya Rent Admin">
              <img src="/images/thihariya-rent-logo.png?v=3" alt="Thihariya Rent" class="adm-sidebar-logo" />
              <span class="adm-sidebar-role">ADMIN</span>
            </a>
          </div>

          <nav class="adm-sidebar-nav">
            <button type="button" data-atab="overview" class="${activeTab === 'overview' ? 'active' : ''}">${navIcons.overview}<span>Dashboard</span></button>
            <button type="button" data-atab="users" class="${activeTab === 'users' ? 'active' : ''}">
              ${navIcons.users}<span>Users &amp; Rentals</span>
              <span class="adm-nav-badge" data-badge="users" hidden>0</span>
            </button>
            <button type="button" data-atab="listings" class="${activeTab === 'listings' ? 'active' : ''}">${navIcons.listings}<span>Listings</span></button>
            <button type="button" data-atab="messages" class="${activeTab === 'messages' ? 'active' : ''}">
              ${navIcons.messages}<span>Messages</span>
              <span class="adm-nav-badge" data-badge="messages" hidden>0</span>
            </button>
            <button type="button" data-atab="locations" class="${activeTab === 'locations' ? 'active' : ''}">${navIcons.locations}<span>Locations</span></button>
            <button type="button" data-atab="banners" class="${activeTab === 'banners' ? 'active' : ''}">${navIcons.banners}<span>Banners &amp; Ads</span></button>
            <button type="button" data-atab="settings" class="${activeTab === 'settings' ? 'active' : ''}">${navIcons.settings}<span>Website Settings</span></button>
          </nav>

          <div class="adm-sidebar-foot">
            <a href="/" data-link class="adm-side-util">${navIcons.external}<span>View Site</span></a>
            <button type="button" id="adm-logout-btn" class="adm-side-util">${navIcons.logout}<span>Logout</span></button>
          </div>
        </aside>

        <div class="adm-workspace">
          <header class="adm-topbar">
            <div class="adm-topbar-left">
              <button type="button" class="adm-mobile-toggle" id="adm-mobile-toggle" aria-label="Toggle admin menu">${navIcons.menu}</button>
            </div>
            <div class="adm-topbar-right">
              <button type="button" class="adm-bell-btn" id="adm-bell-btn" aria-label="Notifications">
                ${navIcons.bell}
                <span class="adm-bell-badge" data-badge="bell" hidden>0</span>
              </button>
              <div class="adm-admin-profile">
                <span class="adm-admin-avatar">${escapeHtml(adminInitial)}</span>
                <div class="adm-admin-meta">
                  <strong>${escapeHtml(adminName)}</strong>
                  <span>${escapeHtml(adminEmail)}</span>
                </div>
              </div>
            </div>
          </header>

          <div class="adm-content">
            <div class="adm-page-head">
              <h1 id="adm-page-title">${escapeHtml(TAB_TITLES[activeTab] || 'DASHBOARD')}</h1>
              <div class="adm-page-actions" id="adm-page-actions" ${activeTab === 'overview' ? '' : 'hidden'}>
                <button type="button" class="adm-action-btn is-dark" data-head-jump="banners">BANNERS</button>
                <button type="button" class="adm-action-btn" data-head-jump="locations">LOCATIONS</button>
                <button type="button" class="adm-action-btn" data-head-jump="users">USERS</button>
                <button type="button" class="adm-action-btn" data-head-jump="messages">MESSAGES</button>
              </div>
            </div>
            <main id="admin-tab-body" class="adm-main"></main>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-atab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.atab));
    });
    root.querySelectorAll('[data-head-jump]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.headJump));
    });
    root.querySelector('#adm-bell-btn')?.addEventListener('click', () => {
      if (Number(overviewCounts.pendingApprovals || 0) > 0) {
        switchTab('users', { userFilter: 'pending' });
      } else if (Number(overviewCounts.unreadMessages || 0) > 0) {
        switchTab('messages', { msgFilter: 'unread' });
      } else {
        switchTab('messages', { msgFilter: 'all' });
      }
    });
    root.querySelector('#adm-mobile-toggle')?.addEventListener('click', () => {
      root.querySelector('.adm-shell')?.classList.toggle('is-nav-open');
    });
    root.querySelector('#adm-side-backdrop')?.addEventListener('click', closeMobileSidebar);
    root.querySelector('#adm-logout-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      const ok = await confirmAction({
        title: 'Sign Out',
        message: 'Are you sure you want to sign out of the admin panel?',
        confirmText: 'Sign Out',
        cancelText: 'Cancel',
        danger: true,
      });
      if (!ok) return;
      const origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.style.opacity = '0.7';
      btn.innerHTML = `<span>Signing out...</span>`;
      try {
        firebaseSignOut().catch(() => {});
        await apiRequest('/api/auth/logout', { method: 'POST' });
        state.user = null;
        state.pendingFirebaseReg = null;
        state.usage = { vehicles: 0, houses: 0, total: 0 };
        renderHeader();
        renderFooter();
        toast('Signed out.');
        navigate('/');
        refreshBootstrap().catch(() => {});
      } catch (err) {
        toast(err.message || 'Sign out failed.', 'error');
        if (btn.isConnected) {
          btn.disabled = false;
          btn.style.opacity = '';
          btn.innerHTML = origHtml;
        }
      }
    });

    if (activeTab !== 'overview') {
      syncOverviewCounts();
    }
    renderTabContent(document.getElementById('admin-tab-body'));
  }

  drawShell();
}
