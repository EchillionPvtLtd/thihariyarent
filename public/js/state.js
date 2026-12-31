import { apiRequest } from './api.js';

export const state = {
  settings: {},
  user: null,
  limits: {
    maxVehicles: 3,
    maxHouses: 1,
    maxImages: 4,
    globalMaxVehicles: 3,
    globalMaxHouses: 1,
    globalMaxImages: 4,
  },
  usage: { vehicles: 0, houses: 0, total: 0 },
  locations: { provinces: [], districts: [], areas: [] },
  stats: { vehicles: 0, houses: 0, shops: 0, areas: 0 },
  firebaseConfig: null,
  pendingFirebaseReg: null,
  homeMode: 'vehicle', // DEFAULT: vehicle
};

export async function refreshBootstrap() {
  const data = await apiRequest('/api/bootstrap');
  state.settings = data.settings || {};
  state.user = data.user || null;
  state.limits = data.limits || state.limits;
  state.usage = data.usage || { vehicles: 0, houses: 0, total: 0 };
  state.locations = data.locations || { provinces: [], districts: [], areas: [] };
  state.stats = data.stats || state.stats;
  state.firebaseConfig = data.firebaseConfig || null;
  return state;
}

let routerFn = null;
export function setRouter(fn) {
  routerFn = fn;
}

export function navigate(path) {
  if (path === location.pathname + location.search) {
    if (routerFn) routerFn();
    return;
  }
  history.pushState({}, '', path);
  if (routerFn) routerFn();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

export function interceptLinks(root = document) {
  root.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-link]');
    if (!a) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const href = a.getAttribute('href');
    if (!href || !href.startsWith('/')) return;
    e.preventDefault();
    navigate(href);
  });
}
