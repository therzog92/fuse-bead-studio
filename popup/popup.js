'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const Palettes = globalThis.FuseBeadPalettes;
  const Storage = globalThis.FuseBeadStorage;

  const els = {
    enabledToggle: document.getElementById('enabledToggle'),
    searchForm: document.getElementById('searchForm'),
    searchInput: document.getElementById('searchInput'),
    boardPreset: document.getElementById('boardPreset'),
    boardW: document.getElementById('boardW'),
    boardH: document.getElementById('boardH'),
    maxBoards: document.getElementById('maxBoards'),
    boardLayout: document.getElementById('boardLayout'),
    paletteId: document.getElementById('paletteId'),
    dither: document.getElementById('dither'),
    viewMode: document.getElementById('viewMode'),
    beadStyle: document.getElementById('beadStyle'),
    bgRemove: document.getElementById('bgRemove'),
    trimMargin: document.getElementById('trimMargin'),
    openStudioBtn: document.getElementById('openStudioBtn'),
    statusHint: document.getElementById('statusHint'),
  };

  // Populate presets & palettes
  for (const preset of Palettes.BOARD_PRESETS) {
    const opt = document.createElement('option');
    opt.value = `${preset.w}x${preset.h}`;
    opt.textContent = preset.label;
    els.boardPreset.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = 'custom';
  customOpt.textContent = 'Custom';
  els.boardPreset.appendChild(customOpt);

  for (const pal of Palettes.PALETTE_LIST) {
    const opt = document.createElement('option');
    opt.value = pal.id;
    opt.textContent = pal.name;
    els.paletteId.appendChild(opt);
  }

  function applyToUI(s) {
    els.enabledToggle.checked = !!s.enabled;
    els.boardW.value = String(s.boardWidth);
    els.boardH.value = String(s.boardHeight);
    const key = `${s.boardWidth}x${s.boardHeight}`;
    const hasPreset = Palettes.BOARD_PRESETS.some((p) => `${p.w}x${p.h}` === key);
    els.boardPreset.value = hasPreset ? key : 'custom';
    els.maxBoards.value = String(s.maxBoards);
    els.boardLayout.value = s.boardLayout || 'auto';
    els.paletteId.value = s.paletteId;
    els.dither.value = s.dither;
    els.viewMode.value = s.viewMode;
    els.beadStyle.value = s.beadStyle;
    els.bgRemove.checked = !!s.bgRemove;
    els.trimMargin.checked = !!s.trimMargin;
  }

  let savedTimer = null;
  async function savePatch(patch) {
    const next = await Storage.save(patch);
    applyToUI(next);
    els.statusHint.textContent = 'Saved · Google Images tabs updated';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      els.statusHint.textContent = 'Changes sync live to open Google Images tabs.';
    }, 1800);
  }

  const initial = await Storage.load();
  applyToUI(initial);

  els.enabledToggle.addEventListener('change', () => savePatch({ enabled: els.enabledToggle.checked }));
  els.boardPreset.addEventListener('change', () => {
    if (els.boardPreset.value === 'custom') return;
    const [w, h] = els.boardPreset.value.split('x').map((n) => parseInt(n, 10));
    savePatch({ boardWidth: w, boardHeight: h });
  });

  const onWhChange = () => {
    const w = Math.max(5, Math.min(150, parseInt(els.boardW.value, 10) || 29));
    const h = Math.max(5, Math.min(150, parseInt(els.boardH.value, 10) || 29));
    savePatch({ boardWidth: w, boardHeight: h });
  };
  els.boardW.addEventListener('change', onWhChange);
  els.boardH.addEventListener('change', onWhChange);

  els.maxBoards.addEventListener('change', () => savePatch({ maxBoards: parseInt(els.maxBoards.value, 10) }));
  els.boardLayout.addEventListener('change', () => savePatch({ boardLayout: els.boardLayout.value }));
  els.paletteId.addEventListener('change', () => savePatch({ paletteId: els.paletteId.value }));
  els.dither.addEventListener('change', () => savePatch({ dither: els.dither.value }));
  els.viewMode.addEventListener('change', () => savePatch({ viewMode: els.viewMode.value }));
  els.beadStyle.addEventListener('change', () => savePatch({ beadStyle: els.beadStyle.value }));
  els.bgRemove.addEventListener('change', () => savePatch({ bgRemove: els.bgRemove.checked }));
  els.trimMargin.addEventListener('change', () => savePatch({ trimMargin: els.trimMargin.checked }));

  els.searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = els.searchInput.value.trim();
    const url = q
      ? `https://www.google.com/search?udm=2&q=${encodeURIComponent(q)}`
      : 'https://www.google.com/imghp';
    await chrome.tabs.create({ url });
    window.close();
  });

  els.openStudioBtn.addEventListener('click', async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL('studio/studio.html') });
    window.close();
  });
});
