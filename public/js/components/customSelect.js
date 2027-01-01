import { escapeHtml, isPhoneView } from '../api.js';

let initialized = false;
let activeSelect = null;
let activeInlineSelect = null;
let backdropEl = null;
let sheetEl = null;
let titleEl = null;
let listEl = null;
let inlineMenuEl = null;

function isMobileSelect() {
  return isPhoneView();
}

function getSelectLabel(sel) {
  if (sel.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
    if (lbl && lbl.textContent.trim()) return lbl.textContent.replace(/:\s*$/, '').replace(/\s*\*\s*$/, '').trim();
  }
  if (sel.getAttribute('aria-label')) return sel.getAttribute('aria-label').trim();
  if (sel.name) {
    const clean = sel.name.replace(/_id$/, '').replace(/_/g, ' ');
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }
  const firstOpt = sel.options?.[0];
  return firstOpt ? firstOpt.textContent.trim() : 'Select Option';
}

function ensureDom() {
  if (backdropEl && sheetEl) return;
  backdropEl = document.createElement('div');
  backdropEl.id = 'custom-select-backdrop';
  backdropEl.className = 'cs-backdrop';

  sheetEl = document.createElement('div');
  sheetEl.id = 'custom-select-sheet';
  sheetEl.className = 'cs-sheet';
  sheetEl.setAttribute('role', 'dialog');
  sheetEl.setAttribute('aria-modal', 'true');
  sheetEl.innerHTML = `
    <div class="cs-head">
      <span class="cs-title">Select</span>
      <button type="button" class="cs-close" aria-label="Close">&times;</button>
    </div>
    <div class="cs-list" role="listbox"></div>
  `;

  titleEl = sheetEl.querySelector('.cs-title');
  listEl = sheetEl.querySelector('.cs-list');

  backdropEl.addEventListener('click', closeSheet);
  sheetEl.querySelector('.cs-close').addEventListener('click', closeSheet);

  document.body.appendChild(backdropEl);
  document.body.appendChild(sheetEl);
}

function closeSheet() {
  activeSelect = null;
  backdropEl?.classList.remove('open');
  sheetEl?.classList.remove('open');
  if (!document.getElementById('mobile-nav-drawer')?.classList.contains('open') &&
      !document.getElementById('filter-sidebar')?.classList.contains('open') &&
      !document.getElementById('map-sidebar')?.classList.contains('open')) {
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
  }
}

function openSheet(sel) {
  if (!sel || sel.disabled || sel.multiple) return;
  ensureDom();
  activeSelect = sel;
  const headerText = getSelectLabel(sel);
  titleEl.textContent = headerText;

  const options = Array.from(sel.options || []);
  const normHeader = headerText.toLowerCase();
  listEl.innerHTML = options
    .map((opt, idx) => {
      const text = opt.textContent.trim();
      const isDuplicateDefault =
        idx === 0 && opt.value === '' && text.toLowerCase() === normHeader;
      const displayLabel = isDuplicateDefault ? 'All' : opt.textContent;
      const selected = idx === sel.selectedIndex;
      const disabled = opt.disabled;
      return `
        <button type="button"
          class="cs-option ${selected ? 'active' : ''}"
          role="option"
          aria-selected="${selected ? 'true' : 'false'}"
          data-idx="${idx}"
          ${disabled ? 'disabled' : ''}>
          <span>${escapeHtml(displayLabel)}</span>
          ${selected ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="square" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>` : ''}
        </button>
      `;
    })
    .join('');

  listEl.querySelectorAll('.cs-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeSelect) return;
      const idx = Number(btn.dataset.idx);
      const changed = activeSelect.selectedIndex !== idx;
      activeSelect.selectedIndex = idx;
      const target = activeSelect;
      closeSheet();
      if (changed) {
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  });

  document.activeElement?.blur?.();
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  backdropEl.classList.add('open');
  sheetEl.classList.add('open');

  // Scroll current active option into view smoothly
  requestAnimationFrame(() => {
    const activeBtn = listEl.querySelector('.cs-option.active');
    if (activeBtn) activeBtn.scrollIntoView({ block: 'center' });
  });
}

function closeInline() {
  if (activeInlineSelect) {
    activeInlineSelect.classList.remove('cs-is-open-down', 'cs-is-open-up');
  }
  activeInlineSelect = null;
  if (inlineMenuEl) {
    inlineMenuEl.classList.remove('open');
    inlineMenuEl.remove();
    inlineMenuEl = null;
  }
}

function openInline(sel) {
  if (!sel || sel.disabled || sel.multiple) return;
  if (activeInlineSelect === sel && inlineMenuEl) {
    closeInline();
    return;
  }
  closeSheet();
  closeInline();

  activeInlineSelect = sel;
  const menu = document.createElement('div');
  menu.className = 'cs-inline-menu';
  menu.setAttribute('role', 'listbox');

  const options = Array.from(sel.options || []);
  menu.innerHTML = options
    .map((opt, idx) => {
      const selected = idx === sel.selectedIndex;
      const disabled = opt.disabled;
      return `
        <button type="button"
          class="cs-inline-opt ${selected ? 'active' : ''}"
          role="option"
          aria-selected="${selected ? 'true' : 'false'}"
          data-idx="${idx}"
          ${disabled ? 'disabled' : ''}>
          <span>${escapeHtml(opt.textContent)}</span>
        </button>
      `;
    })
    .join('');

  document.body.appendChild(menu);
  inlineMenuEl = menu;

  const rect = sel.getBoundingClientRect();
  const cs = getComputedStyle(sel);
  const bwRaw = parseFloat(cs.borderLeftWidth);
  const borderW = Number.isFinite(bwRaw) && bwRaw >= 1 ? Math.min(2, bwRaw) : 1;
  const maxH = isMobileSelect() ? 220 : 280;
  const spaceBelow = window.innerHeight - rect.bottom - 10;
  const spaceAbove = rect.top - 10;
  const openUp = spaceBelow < 150 && spaceAbove > spaceBelow;
  const allowedH = Math.max(96, Math.min(maxH, openUp ? spaceAbove : spaceBelow));

  menu.classList.toggle('is-up', openUp);
  menu.classList.toggle('is-down', !openUp);
  sel.classList.add(openUp ? 'cs-is-open-up' : 'cs-is-open-down');

  menu.style.borderWidth = `${borderW}px`;
  menu.style.width = `${rect.width}px`;
  menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8))}px`;
  menu.style.maxHeight = `${Math.round(allowedH)}px`;
  if (openUp) {
    menu.style.bottom = `${window.innerHeight - rect.top - borderW}px`;
    menu.style.top = 'auto';
  } else {
    menu.style.top = `${rect.bottom - borderW}px`;
    menu.style.bottom = 'auto';
  }

  menu.querySelectorAll('.cs-inline-opt').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!activeInlineSelect) return;
      const idx = Number(btn.dataset.idx);
      const changed = activeInlineSelect.selectedIndex !== idx;
      activeInlineSelect.selectedIndex = idx;
      const target = activeInlineSelect;
      closeInline();
      if (changed) {
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  });

  document.activeElement?.blur?.();
  menu.classList.add('open');
  const activeBtn = menu.querySelector('.cs-inline-opt.active');
  if (activeBtn) activeBtn.scrollIntoView({ block: 'nearest' });

  const sidebar = sel.closest('.filter-sidebar');
  if (sidebar && !sidebar.dataset.csScrollBound) {
    sidebar.dataset.csScrollBound = '1';
    sidebar.addEventListener('scroll', closeInline, { passive: true });
  }
}

export function initCustomSelect() {
  if (initialized) return;
  initialized = true;

  const handleSelect = (e, fromClick) => {
    const sel = e.target?.closest?.('select');
    if (!sel || sel.disabled || sel.multiple) return;
    e.preventDefault();
    e.stopPropagation();
    if (!isMobileSelect() || sel.closest('.filter-sidebar')) {
      if (!fromClick) openInline(sel);
      else if (!inlineMenuEl) openInline(sel);
    } else {
      if (!fromClick) openSheet(sel);
      else if (!sheetEl?.classList.contains('open')) openSheet(sel);
    }
  };

  document.addEventListener('mousedown', (e) => handleSelect(e, false), { capture: true, passive: false });
  document.addEventListener('click', (e) => {
    if (inlineMenuEl && !e.target.closest?.('.cs-inline-menu') && !e.target.closest?.('select')) {
      closeInline();
      return;
    }
    handleSelect(e, true);
  }, { capture: true, passive: false });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (inlineMenuEl) closeInline();
      if (e.key === 'Escape' && sheetEl?.classList.contains('open')) closeSheet();
    }
  });

  window.addEventListener(
    'scroll',
    (e) => {
      if (!inlineMenuEl) return;
      if (e.target?.closest?.('.cs-inline-menu')) return;
      closeInline();
    },
    { capture: true, passive: true }
  );

  window.addEventListener('resize', closeInline, { passive: true });
  window.addEventListener('popstate', () => {
    closeInline();
    closeSheet();
  });
}
