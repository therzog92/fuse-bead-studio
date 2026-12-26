/**
 * Fuse Bead Studio — Cross-context Settings Storage
 * Uses chrome.storage.sync inside the extension and falls back to localStorage
 * when hosted standalone on a Synology NAS or regular web server.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'fuseBeadStudioSettings';

  const DEFAULT_SETTINGS = {
    enabled: true,
    viewMode: 'split', // 'split' | 'expanded' | 'beads-only'
    boardWidth: 29,
    boardHeight: 29,
    maxBoards: 4,
    boardLayout: 'auto', // 'auto' | '1x1' | '2x1' | '1x2' | '2x2' | '3x2' | '2x3' | '3x3' | 'CxR'
    paletteId: 'perler',
    dither: 'none', // 'none' | 'floyd' | 'bayer'
    beadStyle: 'round', // 'round' | 'square' | 'flat'
    bgRemove: true,
    bgTolerance: 28,
    trimMargin: true,
    maxColors: 0,
    brightness: 0,
    contrast: 10,
    saturation: 12,
    showGrid: true,
    showCodes: false,
    showBoardLines: true,
  };

  function hasChromeStorage() {
    return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  }

  async function load() {
    try {
      if (hasChromeStorage()) {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        return { ...DEFAULT_SETTINGS, ...(res[STORAGE_KEY] || {}) };
      }
      const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
      }
    } catch (_) {
      // ignore storage errors and return defaults
    }
    return { ...DEFAULT_SETTINGS };
  }

  async function save(partial) {
    const current = await load();
    const next = { ...current, ...partial };
    try {
      if (hasChromeStorage()) {
        await chrome.storage.local.set({ [STORAGE_KEY]: next });
      } else if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
    } catch (_) {
      // ignore quota/private-mode errors
    }
    return next;
  }

  function onChange(callback) {
    if (hasChromeStorage() && chrome.storage.onChanged) {
      const listener = (changes, area) => {
        if (area === 'local' && changes[STORAGE_KEY]) {
          callback({ ...DEFAULT_SETTINGS, ...(changes[STORAGE_KEY].newValue || {}) });
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
    const listener = (e) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          callback({ ...DEFAULT_SETTINGS, ...JSON.parse(e.newValue) });
        } catch (_) {
          // ignore
        }
      }
    };
    global.addEventListener('storage', listener);
    return () => global.removeEventListener('storage', listener);
  }

  global.FuseBeadStorage = {
    DEFAULT_SETTINGS,
    STORAGE_KEY,
    load,
    save,
    onChange,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
