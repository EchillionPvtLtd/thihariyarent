export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatPrice(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-LK', { maximumFractionDigits: 0 });
}

export function formatUnit(unit) {
  if (unit === 'day') return '/ day';
  if (unit === 'week') return '/ week';
  return '/ month';
}

export function initials(name) {
  const parts = String(name || 'U')
    .trim()
    .split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'U';
}

export function cleanPhoneHref(phone) {
  return String(phone || '').replace(/[^0-9+]/g, '');
}

export function extractCoordsFromMapUrl(url) {
  const s = String(url || '');
  const patterns = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|ll|query)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { lat, lng };
      }
    }
  }
  return null;
}

export function whatsappHref(wa, fallbackPhone, title) {
  let num = String(wa || fallbackPhone || '').replace(/[^0-9]/g, '');
  if (!num) return '';
  if (num.startsWith('0') && num.length === 10) {
    num = '94' + num.slice(1);
  }
  const msg = encodeURIComponent(`Hi, I saw your listing on Thihariya Rent: ${title || ''}`);
  return `https://wa.me/${num}?text=${msg}`;
}

const _apiGetCache = new Map();
const _apiGetInflight = new Map();
const API_CACHE_MAX = 80;

export function clearApiCache() {
  _apiGetCache.clear();
}

export function peekApiCache(url) {
  const entry = _apiGetCache.get(url);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    _apiGetCache.delete(url);
    return undefined;
  }
  return entry.value;
}

export async function getCachedApi(url, ttlMs = 25_000) {
  const hit = peekApiCache(url);
  if (hit !== undefined) return hit;
  if (_apiGetInflight.has(url)) return _apiGetInflight.get(url);
  const p = apiRequest(url)
    .then((data) => {
      if (_apiGetCache.size >= API_CACHE_MAX) {
        const oldest = _apiGetCache.keys().next().value;
        if (oldest !== undefined) _apiGetCache.delete(oldest);
      }
      _apiGetCache.set(url, { value: data, expiresAt: Date.now() + ttlMs });
      return data;
    })
    .finally(() => {
      _apiGetInflight.delete(url);
    });
  _apiGetInflight.set(url, p);
  return p;
}

export async function apiRequest(url, options = {}) {
  const opts = { credentials: 'same-origin', ...options };
  const method = String(opts.method || 'GET').toUpperCase();
  if (opts.body && !(opts.body instanceof FormData) && typeof opts.body !== 'string') {
    opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    opts.body = JSON.stringify(opts.body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    const err = new Error('No internet connection. Please check your network and try again.');
    err.isOffline = true;
    throw err;
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    if (res.status === 503 && data.code === 'DB_OFFLINE') err.isOffline = true;
    throw err;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    clearApiCache();
  }
  return data;
}

export function toast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 3600);
}

export function openModal({ title, bodyHtml, footerHtml = '', maxWidth = 680, onMount }) {
  closeModal();
  const root = document.getElementById('modal-root');
  if (!root) return;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-box" style="max-width:${maxWidth}px" role="dialog" aria-modal="true">
      <div class="modal-header">
        <h3>${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-sm btn-outline" data-modal-close>Close</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
    </div>
  `;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
      closeModal();
    }
  });
  root.appendChild(backdrop);
  if (onMount) onMount(backdrop);
  return backdrop;
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export const PHONE_MEDIA = '(max-width: 720px), (max-width: 1080px) and (orientation: portrait)';
export const USER_MAX_PHOTO_MB = 2;
export const USER_MAX_PHOTO_BYTES = USER_MAX_PHOTO_MB * 1024 * 1024;

export function isPhoneView() {
  return typeof window !== 'undefined' && window.matchMedia(PHONE_MEDIA).matches;
}

export function confirmAction({
  title = 'Confirm',
  message = 'Are you sure?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    document.getElementById('app-confirm-backdrop')?.remove();

    const prevFocus = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.id = 'app-confirm-backdrop';
    backdrop.className = `cf-backdrop${danger ? ' is-danger' : ''}`;
    backdrop.innerHTML = `
      <div class="cf-dialog" role="alertdialog" aria-modal="true" aria-labelledby="cf-title" aria-describedby="cf-desc">
        <h3 id="cf-title" class="cf-title">${escapeHtml(title)}</h3>
        <p id="cf-desc" class="cf-message">${escapeHtml(message)}</p>
        <div class="cf-actions">
          <button type="button" class="cf-btn cf-btn-cancel" data-cf="cancel">${escapeHtml(cancelText)}</button>
          <button type="button" class="cf-btn ${danger ? 'cf-btn-danger' : 'cf-btn-confirm'}" data-cf="ok">${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    let closed = false;
    const focusables = () => Array.from(backdrop.querySelectorAll('button:not([disabled])'));
    const done = (val) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      backdrop.classList.remove('is-open');
      backdrop.classList.add('is-closing');
      setTimeout(() => {
        backdrop.remove();
        if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
          prevFocus.focus();
        }
        resolve(val);
      }, 140);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        done(false);
        return;
      }
      if (e.key === 'Tab') {
        const list = focusables();
        if (!list.length) return;
        const idx = list.indexOf(document.activeElement);
        if (e.shiftKey && idx <= 0) {
          e.preventDefault();
          list[list.length - 1].focus();
        } else if (!e.shiftKey && (idx === -1 || idx >= list.length - 1)) {
          e.preventDefault();
          list[0].focus();
        }
      }
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-cf="cancel"]')) done(false);
      else if (e.target.closest('[data-cf="ok"]')) done(true);
    });

    document.addEventListener('keydown', onKey);
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => backdrop.classList.add('is-open'));

    const initialFocus = danger
      ? backdrop.querySelector('.cf-btn-cancel')
      : backdrop.querySelector('[data-cf="ok"]');
    initialFocus?.focus();
  });
}

export function showAlert(el, message, type = 'error', { scroll = true } = {}) {
  if (!el) return;
  if (!message) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = `<div class="alert alert-${escapeHtml(type)}" role="alert">${escapeHtml(message)}</div>`;
  const box = el.firstElementChild;
  if (scroll && box && typeof box.scrollIntoView === 'function') {
    const r = box.getBoundingClientRect();
    if (r.top < 76 || r.bottom > window.innerHeight - 68) {
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
}

export function setButtonBusy(btn, label = '') {
  if (!btn) return () => {};
  if (btn.dataset.origHtml === undefined) {
    btn.dataset.origHtml = btn.innerHTML;
  }
  btn.disabled = true;
  btn.classList.add('is-busy');
  btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span>${label ? `<span>${escapeHtml(label)}</span>` : ''}`;
  return () => {
    btn.disabled = false;
    btn.classList.remove('is-busy');
    if (btn.dataset.origHtml !== undefined) {
      btn.innerHTML = btn.dataset.origHtml;
      delete btn.dataset.origHtml;
    }
  };
}

export function spinnerHtml(label = 'Loading...', size = 'md') {
  const cls = size === 'sm' ? 'spinner spinner-sm' : 'spinner';
  return `<div class="spinner-wrap${size === 'sm' ? ' is-inline' : ''}" role="status" aria-live="polite"><span class="${cls}" aria-hidden="true"></span>${label ? `<span>${escapeHtml(label)}</span>` : ''}</div>`;
}

export async function nativeShare({ title, text, url, imageUrl, filename = 'share.jpg' }) {
  if (navigator.share) {
    const payload = { title, text };
    if (imageUrl && navigator.canShare) {
      try {
        const resp = await fetch(imageUrl);
        if (resp.ok) {
          const blob = await resp.blob();
          const ext = blob.type.includes('png') ? 'png' : 'jpg';
          const file = new File([blob], `${filename}.${ext}`, { type: blob.type || 'image/jpeg' });
          if (navigator.canShare({ files: [file] })) payload.files = [file];
        }
      } catch {
        // Fall back to text + URL share
      }
    }
    if (!payload.files) payload.url = url;
    try {
      await navigator.share(payload);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (payload.files) {
        try {
          await navigator.share({ title, text, url });
          return;
        } catch (err2) {
          if (err2 && err2.name === 'AbortError') return;
        }
      }
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Details & link copied.');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('Details & link copied.');
  }
}

// Sparse, plain monochrome functional SVG icons (no decorative AI glyphs)
export const icon = {
  pin: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`,
  camera: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="7" width="18" height="13" rx="1"/><path d="M8 7l1.5-3h5L16 7"/><circle cx="12" cy="13.5" r="3"/></svg>`,
  eye: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><path d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"/><path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg>`,
  share: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><path d="M7.217 10.907a2.25 2.25 0 1 0 0 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186 9.566-5.314m-9.566 7.5 9.566 5.314m0 0a2.25 2.25 0 1 0 3.935 2.186 2.25 2.25 0 0 0-3.935-2.186Zm0-12.814a2.25 2.25 0 1 0 3.933-2.185 2.25 2.25 0 0 0-3.933 2.185Z"/></svg>`,
  shareCurve: `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="flex-shrink:0"><path d="M14 5v4C7 10 4 15 3 20c2.5-3.5 6-5.1 11-5.1V19l7-7-7-7Z"/></svg>`,
  phone: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.1 5.2 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.4 2.1L9.1 11a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.6 2.9.7A2 2 0 0 1 22 16.9Z"/></svg>`,
  whatsapp: `<svg width="16" height="16" viewBox="0 0 32 32" aria-hidden="true" style="flex-shrink:0"><path fill="#25D366" d="M16 2C8.28 2 2 8.28 2 16c0 2.47.65 4.88 1.88 7.01L2 30l7.19-1.85A13.94 13.94 0 0 0 16 30c7.72 0 14-6.28 14-14S23.72 2 16 2Z"/><path fill="#fff" d="M23.16 19.9c-.31-.16-1.85-.91-2.14-1.02-.29-.1-.5-.16-.7.16-.21.31-.81 1.02-.99 1.22-.18.21-.37.24-.68.08-.31-.16-1.33-.49-2.53-1.56-.93-.83-1.56-1.86-1.75-2.17-.18-.31-.02-.48.14-.64.14-.14.31-.37.47-.55.16-.18.21-.31.31-.52.1-.21.05-.39-.03-.55-.08-.16-.7-1.69-.96-2.32-.25-.61-.51-.53-.7-.54h-.6c-.21 0-.55.08-.83.39-.29.31-1.09 1.07-1.09 2.6s1.12 3.02 1.28 3.23c.16.21 2.2 3.36 5.34 4.71.75.32 1.33.52 1.78.66.75.24 1.43.2 1.97.12.6-.09 1.85-.76 2.11-1.49.26-.73.26-1.35.18-1.49-.08-.13-.29-.21-.6-.37Z"/></svg>`,
  facebook: `<svg width="16" height="16" viewBox="0 0 32 32" aria-hidden="true" style="flex-shrink:0"><circle cx="16" cy="16" r="14" fill="#1877F2"/><path fill="#fff" d="M18.4 29.8V17.4h4.1l.6-4.8h-4.7V9.5c0-1.4.4-2.3 2.4-2.3h2.5V2.9c-.4-.1-1.9-.2-3.7-.2-3.6 0-6.1 2.2-6.1 6.3v3.6H9.4v4.8h4.1v12.4c.8.1 1.6.2 2.5.2.8 0 1.6-.1 2.4-.2Z"/></svg>`,
  instagram: `<svg width="16" height="16" viewBox="0 0 32 32" aria-hidden="true" style="flex-shrink:0"><defs><radialGradient id="igGrad" cx="30%" cy="107%" r="150%"><stop offset="0%" stop-color="#fdf497"/><stop offset="5%" stop-color="#fdf497"/><stop offset="45%" stop-color="#fd5949"/><stop offset="60%" stop-color="#d6249f"/><stop offset="90%" stop-color="#285AEB"/></radialGradient></defs><rect x="2" y="2" width="28" height="28" rx="7" fill="url(#igGrad)"/><rect x="7" y="7" width="18" height="18" rx="5" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="16" cy="16" r="4.5" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="21.8" cy="10.2" r="1.4" fill="#fff"/></svg>`,
  facebookMono: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="flex-shrink:0"><path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5Z"/></svg>`,
  instagramMono: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>`,
  whatsappMono: `<svg width="15" height="15" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" style="flex-shrink:0"><path d="M16 3C8.82 3 3 8.82 3 16c0 2.38.64 4.71 1.85 6.75L3 29l6.43-1.78A12.94 12.94 0 0 0 16 29c7.18 0 13-5.82 13-13S23.18 3 16 3Zm0 23.6c-2.16 0-4.27-.58-6.11-1.68l-.44-.26-3.82 1.06 1.02-3.72-.29-.46A10.58 10.58 0 0 1 5.4 16C5.4 10.15 10.15 5.4 16 5.4S26.6 10.15 26.6 16 21.85 26.6 16 26.6Zm5.81-7.92c-.32-.16-1.88-.93-2.17-1.03-.29-.11-.5-.16-.72.16-.21.32-.82 1.03-1.01 1.24-.18.21-.37.24-.69.08-.32-.16-1.34-.49-2.55-1.57-.94-.84-1.58-1.88-1.76-2.2-.19-.32-.02-.49.14-.65.14-.14.32-.37.48-.56.16-.18.21-.32.32-.53.1-.21.05-.4-.03-.56-.08-.16-.72-1.72-.98-2.36-.26-.62-.52-.54-.72-.55h-.61c-.21 0-.56.08-.85.4-.29.32-1.11 1.09-1.11 2.65s1.14 3.07 1.3 3.28c.16.21 2.24 3.42 5.42 4.79.76.33 1.35.52 1.81.67.76.24 1.45.21 2 .13.61-.09 1.88-.77 2.15-1.51.26-.74.26-1.38.18-1.51-.08-.13-.29-.21-.61-.37Z"/></svg>`,
  verifiedTick: `<svg class="verified-tick" width="16" height="16" viewBox="0 0 24 24" aria-label="Verified rental" role="img"><title>Verified rental</title><path fill="#e52424" fill-rule="evenodd" d="M8.603 3.799A4.49 4.49 0 0 1 12 2.25c1.357 0 2.573.6 3.397 1.549a4.49 4.49 0 0 1 3.498 1.307 4.491 4.491 0 0 1 1.307 3.497A4.49 4.49 0 0 1 21.75 12a4.49 4.49 0 0 1-1.549 3.397 4.491 4.491 0 0 1-1.307 3.497 4.491 4.491 0 0 1-3.497 1.307A4.49 4.49 0 0 1 12 21.75a4.49 4.49 0 0 1-3.397-1.549 4.49 4.49 0 0 1-3.498-1.306 4.491 4.491 0 0 1-1.307-3.498A4.49 4.49 0 0 1 2.25 12c0-1.357.6-2.573 1.549-3.397a4.49 4.49 0 0 1 1.307-3.497 4.49 4.49 0 0 1 3.497-1.307Zm7.007 6.387a.75.75 0 1 0-1.22-.872l-3.236 4.53L9.53 12.22a.75.75 0 0 0-1.06 1.06l2.25 2.25a.75.75 0 0 0 1.14-.094l3.75-5.25Z" clip-rule="evenodd"/></svg>`,
};
