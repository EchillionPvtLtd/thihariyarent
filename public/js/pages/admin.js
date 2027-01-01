import {
  apiRequest,
  escapeHtml,
  formatPrice,
  formatUnit,
  initials,
  openModal,
  closeModal,
  confirmAction,
  toast,
  spinnerHtml,
  icon,
} from '../api.js';
import { state, refreshBootstrap } from '../state.js';
import { renderHeader, renderFooter } from '../components/header.js';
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

  async function runAction(btn, fn) {
    if (btn) btn.disabled = true;
    try {
      await fn();
    } catch (err) {
      toast(err.message || 'Action failed.', 'error');
      if (btn) btn.disabled = false;
    }
  }

  function updateNavBadges() {
    const pBadge = root.querySelector('[data-badge="users"]');
    const mBadge = root.querySelector('[data-badge="messages"]');
    if (pBadge) {
      const n = Number(overviewCounts.pendingApprovals || 0);
      pBadge.textContent = String(n);
      pBadge.hidden = n === 0;
    }
    if (mBadge) {
      const n = Number(overviewCounts.unreadMessages || 0);
      mBadge.textContent = String(n);
      mBadge.hidden = n === 0;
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
    const body = document.getElementById('admin-tab-body');
    if (body) renderTabContent(body);
  }

  // =========================================================
  // TAB: OVERVIEW
  // =========================================================
  async function renderOverviewTab(container) {
    const ov = await apiRequest('/api/admin/overview');
    overviewCounts = ov.counts || overviewCounts;
    updateNavBadges();
    const c = ov.counts;
    const s = ov.settings;
    const pendingCount = Number(c.pendingApprovals || 0);
    const unreadCount = Number(c.unreadMessages || 0);

    container.innerHTML = `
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

      <div class="adm-kpi-grid">
        <div class="adm-kpi is-yellow">
          <div class="adm-kpi-label">Total Listings</div>
          <div class="adm-kpi-value">${c.totalListings}</div>
          <div class="adm-kpi-sub">${c.featuredListings || 0} featured on Home</div>
        </div>
        <div class="adm-kpi">
          <div class="adm-kpi-label">Vehicles</div>
          <div class="adm-kpi-value">${c.vehicles}</div>
          <div class="adm-kpi-sub">Active &amp; archived</div>
        </div>
        <div class="adm-kpi">
          <div class="adm-kpi-label">Properties</div>
          <div class="adm-kpi-value">${c.houses}</div>
          <div class="adm-kpi-sub">Houses, rooms &amp; shops</div>
        </div>
        <div class="adm-kpi">
          <div class="adm-kpi-label">Accounts &amp; Rentals</div>
          <div class="adm-kpi-value">${c.users}</div>
          <div class="adm-kpi-sub">${c.featuredShops} featured rentals</div>
        </div>
        <div class="adm-kpi ${pendingCount > 0 ? 'is-danger' : ''}">
          <div class="adm-kpi-label">Pending Approvals</div>
          <div class="adm-kpi-value">${pendingCount}</div>
          <div class="adm-kpi-sub">${pendingCount > 0 ? 'Action needed' : 'All caught up'}</div>
        </div>
        <div class="adm-kpi ${unreadCount > 0 ? 'is-yellow' : ''}">
          <div class="adm-kpi-label">Unread Messages</div>
          <div class="adm-kpi-value">${unreadCount}</div>
          <div class="adm-kpi-sub">${c.areas} areas | ${c.banners} active banners</div>
        </div>
      </div>

      <div class="adm-card">
        <div class="adm-card-head">
          <h2>Quick Actions</h2>
        </div>
        <div class="adm-quick-grid">
          <button type="button" class="adm-quick-btn" data-jump="users">
            <strong>Users &amp; Rentals</strong>
            <span>Approve, verify, feature &amp; set quotas</span>
          </button>
          <button type="button" class="adm-quick-btn" data-jump="listings">
            <strong>Manage Listings</strong>
            <span>Status, featured pins &amp; coordinates</span>
          </button>
          <button type="button" class="adm-quick-btn" data-jump="settings">
            <strong>Settings &amp; Limits</strong>
            <span>Global upload limits &amp; site copy</span>
          </button>
          <button type="button" class="adm-quick-btn" data-jump="locations">
            <strong>Locations</strong>
            <span>Provinces, districts &amp; area centers</span>
          </button>
          <button type="button" class="adm-quick-btn" data-jump="banners">
            <strong>Ad Banners</strong>
            <span>Manage home promo slots &amp; images</span>
          </button>
          <button type="button" class="adm-quick-btn" data-jump="messages">
            <strong>Messages</strong>
            <span>Inquiries, approvals &amp; verifications</span>
          </button>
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
  async function renderSettingsTab(container) {
    const res = await apiRequest('/api/admin/settings');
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
              <label>Home Hero Title</label>
              <input name="hero_title" class="input" value="${escapeHtml(s.hero_title || '')}" />
            </div>
            <div class="field">
              <label>Home Hero Subtitle</label>
              <textarea name="hero_subtitle" class="textarea" style="min-height:70px;">${escapeHtml(s.hero_subtitle || '')}</textarea>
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
      alertEl.innerHTML = '';
      saveBtn.disabled = true;
      try {
        const fd = new FormData(e.target);
        await apiRequest('/api/admin/settings', {
          method: 'PUT',
          body: Object.fromEntries(fd.entries()),
        });
        await refreshBootstrap();
        renderHeader();
        renderFooter();
        alertEl.innerHTML = `<div class="alert alert-success">Settings saved and applied across the site.</div>`;
        toast('Site settings saved.');
      } catch (err) {
        alertEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      } finally {
        saveBtn.disabled = false;
      }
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
              <th style="text-align:right;">Actions</th>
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
        try {
          await apiRequest(`/api/admin/listings/${sel.dataset.statusId}`, {
            method: 'PATCH',
            body: { status: next },
          });
          const item = listings.find((x) => x.id === Number(sel.dataset.statusId));
          if (item) item.status = next;
          prev = next;
          toast('Status updated.');
          renderListingsView(container);
        } catch (err) {
          sel.value = prev;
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

  async function renderListingsTab(container, reuseData = false) {
    if (!reuseData) {
      const res = await apiRequest('/api/admin/listings');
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
        const hay = `${u.name || ''} ${u.shop_name || ''} ${u.email || ''} ${u.phone || ''} ${u.area_name || ''}`.toLowerCase();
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
              <th style="text-align:right;">Actions</th>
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
                          <div class="adm-item-sub">
                            <span class="badge ${u.role === 'admin' ? 'badge-dark' : 'badge-light'}">${escapeHtml(u.role)}</span>
                            <span class="adm-muted">${escapeHtml(u.area_name || 'No area')}${u.phone ? ` | ${escapeHtml(u.phone)}` : ''}</span>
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
                        <button type="button" class="adm-flag-btn ${u.is_shop ? 'is-dark' : ''}" data-toggle-shop="${u.id}" data-val="${u.is_shop ? '1' : '0'}">${u.is_shop ? 'Rental: On' : 'Rental: Off'}</button>
                        <button type="button" class="adm-flag-btn ${u.is_featured_shop ? 'is-yellow' : ''}" data-toggle-fshop="${u.id}" data-val="${u.is_featured_shop ? '1' : '0'}">${u.is_featured_shop ? 'Featured: On' : 'Featured: Off'}</button>
                        <button type="button" class="adm-flag-btn ${u.is_verified ? 'is-verified' : ''}" data-toggle-verified="${u.id}" data-val="${u.is_verified ? '1' : '0'}">${u.is_verified ? 'Verified' : 'Verify'}</button>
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
                    <div class="adm-muted">${escapeHtml(u.area_name || 'No area')}${u.phone ? ` | ${escapeHtml(u.phone)}` : ''} | ${u.vehicle_count} V | ${u.house_count} H</div>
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
                  <button type="button" class="adm-flag-btn ${u.is_shop ? 'is-dark' : ''}" data-toggle-shop="${u.id}" data-val="${u.is_shop ? '1' : '0'}">${u.is_shop ? 'Rental: On' : 'Rental: Off'}</button>
                  <button type="button" class="adm-flag-btn ${u.is_featured_shop ? 'is-yellow' : ''}" data-toggle-fshop="${u.id}" data-val="${u.is_featured_shop ? '1' : '0'}">${u.is_featured_shop ? 'Featured: On' : 'Featured: Off'}</button>
                  <button type="button" class="adm-flag-btn ${u.is_verified ? 'is-verified' : ''}" data-toggle-verified="${u.id}" data-val="${u.is_verified ? '1' : '0'}">${u.is_verified ? 'Verified' : 'Verify'}</button>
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

    listBody.querySelectorAll('[data-toggle-shop]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.val !== '1';
        const ok = await confirmAction({
          title: next ? 'Mark as Rental Business' : 'Remove Rental Flag',
          message: next
            ? 'List this account as a local Rental Business?'
            : 'Remove the local Rental Business flag from this account?',
          confirmText: next ? 'Confirm' : 'Remove',
        });
        if (!ok) return;
        await runAction(btn, async () => {
          await apiRequest(`/api/admin/users/${btn.dataset.toggleShop}`, {
            method: 'PATCH',
            body: { is_shop: next },
          });
          toast('Updated rental flag.');
          await reloadUsers();
        });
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
            body: { is_featured_shop: next, is_shop: true },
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

  async function renderUsersTab(container) {
    const res = await apiRequest('/api/admin/users');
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
  async function renderLocationsTab(container) {
    const loc = await apiRequest('/api/locations');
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
      const name = new FormData(e.target).get('name');
      const ok = await confirmAction({
        title: 'Add Province',
        message: `Add new province "${name}"?`,
        confirmText: 'Add Province',
      });
      if (!ok) return;
      await runAction(e.submitter, async () => {
        await apiRequest('/api/admin/provinces', { method: 'POST', body: { name } });
        toast('Province added.');
        await syncLoc();
      });
    });

    container.querySelectorAll('[data-save-prov]').forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.dataset.saveProv;
        const name = container.querySelector(`[data-prov-name="${id}"]`).value;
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
      const name = fd.get('name');
      const ok = await confirmAction({
        title: 'Add District',
        message: `Add new district "${name}"?`,
        confirmText: 'Add District',
      });
      if (!ok) return;
      await runAction(e.submitter, async () => {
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
        const name = container.querySelector(`[data-dist-name="${id}"]`).value;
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
      const ok = await confirmAction({
        title: 'Add Area',
        message: `Add new area "${fd.get('name')}"?`,
        confirmText: 'Add Area',
      });
      if (!ok) return;
      await runAction(e.submitter, async () => {
        await apiRequest('/api/admin/areas', {
          method: 'POST',
          body: Object.fromEntries(fd.entries()),
        });
        toast('Area added.');
        await syncLoc();
      });
    });

    container.querySelectorAll('[data-save-area]').forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.dataset.saveArea;
        const name = container.querySelector(`[data-area-name="${id}"]`).value;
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
              lat: container.querySelector(`[data-area-lat="${id}"]`).value,
              lng: container.querySelector(`[data-area-lng="${id}"]`).value,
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
  async function renderBannersTab(container) {
    const res = await apiRequest('/api/admin/banners');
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
                    b.image_url
                      ? `<img src="${escapeHtml(b.image_url)}" alt="" />`
                      : `<span>${escapeHtml(b.theme || 'dark')}</span>`
                  }
                </div>
                <div class="adm-banner-info">
                  <div class="adm-m-badges">
                    <span class="badge badge-dark">${escapeHtml(slotLabel(b.slot))}</span>
                    <span class="badge badge-light">${escapeHtml(b.theme || 'dark')}</span>
                    <span class="badge ${b.is_active ? 'badge-green' : 'badge-hidden'}">${b.is_active ? 'Active' : 'Off'}</span>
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

  async function renderMessagesTab(container) {
    const res = await apiRequest('/api/admin/messages');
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
        const latInput = backdrop.querySelector('#cm-lat');
        const lngInput = backdrop.querySelector('#cm-lng');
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
        backdrop.querySelector('#cm-area').addEventListener('change', (e) => {
          const opt = e.target.selectedOptions[0];
          if (opt && opt.dataset.lat && opt.dataset.lng) {
            latInput.value = opt.dataset.lat;
            lngInput.value = opt.dataset.lng;
            picker?.setPosition(opt.dataset.lat, opt.dataset.lng, 14);
          }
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
          <div class="field">
            <label>Optional Ad Image Upload</label>
            ${
              b.image_url
                ? `<div class="adm-banner-modal-preview"><img src="${escapeHtml(b.image_url)}" alt="Current banner" /></div>`
                : ''
            }
            <input name="image" type="file" accept="image/*" class="input" style="padding:6px;" />
            <div class="field-hint">Exact banner slot height: 240px. Recommended size: 900 &times; 240 px (2-column) or 1400 &times; 240 px (full-width).</div>
            ${
              b.image_url
                ? `<label class="checkbox-row" style="margin-top:6px;"><input type="checkbox" name="remove_image" value="1" /> Remove current uploaded image</label>`
                : ''
            }
          </div>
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
    container.innerHTML = spinnerHtml('Loading...');
    try {
      if (activeTab === 'overview') return await renderOverviewTab(container);
      if (activeTab === 'settings') return await renderSettingsTab(container);
      if (activeTab === 'listings') return await renderListingsTab(container);
      if (activeTab === 'users') return await renderUsersTab(container);
      if (activeTab === 'locations') return await renderLocationsTab(container);
      if (activeTab === 'banners') return await renderBannersTab(container);
      if (activeTab === 'messages') return await renderMessagesTab(container);
    } catch (err) {
      container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message || 'Failed to load section.')}</div>`;
    }
  }

  function drawShell() {
    root.innerHTML = `
      <div class="adm-banner">
        <div class="container adm-banner-inner">
          <div>
            <span class="adm-eyebrow">ADMIN CONTROL</span>
            <h1>Admin Panel</h1>
            <p>Manage approvals, rentals, listings, upload limits, locations, banners &amp; messages.</p>
          </div>
          <div class="adm-banner-actions">
            <a href="/" data-link class="btn btn-outline adm-btn-ghost">View Site</a>
            <a href="/dashboard?tab=new" data-link class="btn btn-yellow">+ Add Listing</a>
          </div>
        </div>
      </div>

      <section class="adm-section">
        <div class="container">
          <div class="adm-layout">
            <aside class="adm-nav" aria-label="Admin sections">
              <button type="button" data-atab="overview" class="${activeTab === 'overview' ? 'active' : ''}"><span>Overview</span></button>
              <button type="button" data-atab="users" class="${activeTab === 'users' ? 'active' : ''}">
                <span>Users &amp; Rentals</span>
                <span class="adm-nav-badge" data-badge="users" hidden>0</span>
              </button>
              <button type="button" data-atab="listings" class="${activeTab === 'listings' ? 'active' : ''}"><span>Listings</span></button>
              <button type="button" data-atab="messages" class="${activeTab === 'messages' ? 'active' : ''}">
                <span>Messages</span>
                <span class="adm-nav-badge" data-badge="messages" hidden>0</span>
              </button>
              <button type="button" data-atab="locations" class="${activeTab === 'locations' ? 'active' : ''}"><span>Locations</span></button>
              <button type="button" data-atab="banners" class="${activeTab === 'banners' ? 'active' : ''}"><span>Ad Banners</span></button>
              <button type="button" data-atab="settings" class="${activeTab === 'settings' ? 'active' : ''}"><span>Settings</span></button>
            </aside>
            <main id="admin-tab-body" class="adm-main"></main>
          </div>
        </div>
      </section>
    `;

    root.querySelectorAll('[data-atab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.atab));
    });

    if (activeTab !== 'overview') {
      syncOverviewCounts();
    }
    renderTabContent(document.getElementById('admin-tab-body'));
  }

  drawShell();
}
