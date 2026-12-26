/**
 * Fuse Bead Studio — Google Images Side-by-Side Content Script
 *
 * Injects a live fuse-bead render directly beside every Google Images result.
 * Includes a compact floating Shadow DOM toolbar for live adjustments to:
 *   - Board Size (e.g. 14x14, 20x20, 28x28, 29x29, 50x50, custom)
 *   - Max Boards to Stitch (1..9) & Layout (Auto, Pair, Quadrants, etc.)
 *   - Bead Palette (Perler, Artkal, Hama, Full Color)
 *   - Dithering & Background Removal
 *   - View Mode (Side-by-Side Split, Expanded Pair, Beads Only, Off)
 *
 * Clicking any bead render opens the full Pattern Studio with that image
 * preloaded so you can edit individual beads and save as quadrants/pairs/ZIP.
 */
(function () {
  'use strict';

  const Palettes = globalThis.FuseBeadPalettes;
  const Storage = globalThis.FuseBeadStorage;
  const Engine = globalThis.FuseBeadEngine;
  const Exporter = globalThis.FuseBeadExporter;

  if (!Palettes || !Storage || !Engine || !Exporter) return;

  // Guard against double injection
  if (globalThis.__fuseBeadStudioInjected) return;
  globalThis.__fuseBeadStudioInjected = true;

  let settings = { ...Storage.DEFAULT_SETTINGS };
  let activeEntries = []; // { img, wrap, origSlot, beadSlot, canvas, badge, sourceUrl, title, pattern, cachedDataUrl, highResUrl, renderedKey }
  let renderQueue = [];
  let activeWorkers = 0;
  const MAX_CONCURRENCY = 3;
  let lastUrl = location.href;
  let scanTimer = null;
  let toolbarRefs = null;
  let hoverPreviewEl = null;
  let hoverPreviewCanvas = null;
  let hoverPreviewLabel = null;
  let currentHoverEntry = null;
  let cleanOverlayEl = null;
  let cleanGridEl = null;
  let cleanCountEl = null;
  let intersectionObserver = null;
  let mutationObserver = null;
  let settingsVersion = 0;

  function isGoogleImagesPage() {
    const url = new URL(location.href);
    const udm = url.searchParams.get('udm');
    const tbm = url.searchParams.get('tbm');
    return udm === '2' || tbm === 'isch' || url.pathname === '/imghp';
  }

  function settingsHash(s) {
    return [
      s.boardWidth,
      s.boardHeight,
      s.maxBoards,
      s.boardLayout,
      s.paletteId,
      s.dither,
      s.beadStyle,
      s.bgRemove ? 1 : 0,
      s.bgTolerance,
      s.trimMargin ? 1 : 0,
      s.maxColors,
      s.brightness,
      s.contrast,
      s.saturation,
    ].join('|');
  }

  function extractResultMeta(img) {
    let title = (img.alt || '').trim();
    if (!title) {
      const card = img.closest('[data-docid], [data-id], .isv-r, [data-ri]');
      if (card) {
        const heading = card.querySelector('h3, [role="heading"], a[title]');
        title = (heading && (heading.textContent || heading.getAttribute('title'))) || '';
      }
    }
    title = title.trim().slice(0, 60) || 'Google Image Pattern';

    let highResUrl = '';
    const link = img.closest('a[href*="/imgres"]');
    if (link) {
      try {
        const u = new URL(link.href, location.origin);
        highResUrl = u.searchParams.get('imgurl') || '';
      } catch (_) {
        // ignore
      }
    }

    return { title, highResUrl };
  }

  function isCandidateImage(img) {
    if (!img || img.tagName !== 'IMG') return false;
    if (img.dataset.fbsAttached === '1') return false;
    if (img.closest('#fbs-shadow-host, #fbs-hover-host, .fbs-pair-wrap')) return false;
    // Skip header, search bar, footer, navigation, related chips
    if (img.closest('header, nav, footer, [role="search"], form, [role="navigation"]')) return false;

    const src = img.currentSrc || img.src || '';
    if (!src || src.startsWith('chrome-extension://')) return false;
    if (src.includes('googlelogo') || src.includes('gstatic.com/images/branding')) return false;

    const rect = img.getBoundingClientRect();
    // Skip tiny icons, favicons, avatars
    if (rect.width < 72 || rect.height < 58) return false;
    // Skip gigantic hero/side-panel images inside Google's right detail pane
    if (rect.width > 560 && rect.height > 460) return false;

    // Must sit inside a recognizable result container OR have a decent thumbnail src
    const isThumbSrc =
      src.startsWith('data:image/') ||
      src.includes('encrypted-tbn0.gstatic.com') ||
      src.includes('googleusercontent.com');
    const inResultCard = !!img.closest('[data-docid], [data-id], [data-ri], .isv-r, a[href*="/imgres"]');
    if (!isThumbSrc && !inResultCard) return false;

    // Skip small favicons inside result footers
    const cls = img.className || '';
    if (typeof cls === 'string' && /\bfavicon\b/i.test(cls)) return false;

    return true;
  }

  function ensureCleanOverlay() {
    if (cleanOverlayEl) return;
    const host = document.createElement('div');
    host.id = 'fbs-clean-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483640;display:none;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
      .shell {
        position: fixed;
        inset: 0;
        background: #0b1120;
        color: #f8fafc;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .topbar {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 20px;
        background: rgba(15, 23, 42, 0.96);
        border-bottom: 1px solid rgba(56, 189, 248, 0.25);
        flex-shrink: 0;
      }
      .brand {
        font-size: 15px;
        font-weight: 800;
        color: #38bdf8;
        white-space: nowrap;
      }
      .search {
        flex: 1;
        max-width: 460px;
        display: flex;
        gap: 6px;
      }
      .search input {
        flex: 1;
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 8px;
        padding: 7px 12px;
        font-size: 13px;
      }
      .search input:focus { outline: 2px solid #38bdf8; outline-offset: 1px; }
      .btn {
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #475569;
        border-radius: 8px;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
      }
      .btn:hover { background: #334155; }
      .btn-primary { background: #0284c7; border-color: #38bdf8; }
      .btn-primary:hover { background: #0ea5e9; }
      .count {
        font-size: 12px;
        color: #94a3b8;
        white-space: nowrap;
        margin-left: auto;
      }
      .scroll {
        flex: 1;
        overflow-y: auto;
        padding: 18px 20px 92px;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
        gap: 14px;
      }
      .card {
        background: #111827;
        border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 12px;
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        transition: border-color 0.15s ease, transform 0.15s ease;
      }
      .card:hover {
        border-color: rgba(56, 189, 248, 0.65);
        transform: translateY(-1px);
      }
      .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        height: 210px;
      }
      .pane {
        background: #0b0f19;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        padding: 4px;
      }
      .pane img, .pane canvas {
        max-width: 100%;
        max-height: 100%;
        width: auto;
        height: auto;
        object-fit: contain;
        display: block;
        border-radius: 4px;
      }
      .foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .badge {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 12px;
        font-weight: 700;
        color: #e2e8f0;
        background: #1e293b;
        padding: 3px 8px;
        border-radius: 6px;
      }
      .badge span { color: #38bdf8; }
      .acts { display: flex; gap: 5px; }
      .act {
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #475569;
        border-radius: 6px;
        padding: 4px 8px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .act:hover { background: #0284c7; border-color: #38bdf8; }
      .act-primary { background: #0284c7; border-color: #38bdf8; }
      .empty {
        color: #94a3b8;
        font-size: 14px;
        padding: 40px;
        text-align: center;
      }
    `;

    const shell = document.createElement('div');
    shell.className = 'shell';

    const topbar = document.createElement('div');
    topbar.className = 'topbar';

    const brand = document.createElement('div');
    brand.className = 'brand';
    brand.textContent = 'Fuse Bead Gallery';

    const form = document.createElement('form');
    form.className = 'search';
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Search new image patterns…';
    try {
      input.value = new URL(location.href).searchParams.get('q') || '';
    } catch (_) {}
    const goBtn = document.createElement('button');
    goBtn.type = 'submit';
    goBtn.className = 'btn btn-primary';
    goBtn.textContent = 'Search';
    form.appendChild(input);
    form.appendChild(goBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      location.href = `https://www.google.com/search?udm=2&q=${encodeURIComponent(q)}`;
    });

    cleanCountEl = document.createElement('div');
    cleanCountEl.className = 'count';

    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'btn';
    exitBtn.textContent = 'Exit App View';
    exitBtn.addEventListener('click', () => updateSettings({ cleanGrid: false }));

    topbar.appendChild(brand);
    topbar.appendChild(form);
    topbar.appendChild(cleanCountEl);
    topbar.appendChild(exitBtn);

    const scroll = document.createElement('div');
    scroll.className = 'scroll';
    cleanGridEl = document.createElement('div');
    cleanGridEl.className = 'grid';
    scroll.appendChild(cleanGridEl);

    shell.appendChild(topbar);
    shell.appendChild(scroll);
    shadow.appendChild(style);
    shadow.appendChild(shell);
    document.body.appendChild(host);
    cleanOverlayEl = host;
  }

  function renderCleanOverlay() {
    if (!settings.cleanGrid || !settings.enabled) {
      if (cleanOverlayEl) cleanOverlayEl.style.display = 'none';
      return;
    }
    ensureCleanOverlay();
    cleanOverlayEl.style.display = 'block';
    const ready = activeEntries.filter((e) => e.pattern);
    cleanCountEl.textContent = `${ready.length} pattern${ready.length === 1 ? '' : 's'}`;
    cleanGridEl.replaceChildren();

    if (ready.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Rendering fuse bead patterns…';
      cleanGridEl.appendChild(empty);
      return;
    }

    for (const entry of ready) {
      const card = document.createElement('div');
      card.className = 'card';

      const pair = document.createElement('div');
      pair.className = 'pair';

      const origPane = document.createElement('div');
      origPane.className = 'pane';
      const origImg = document.createElement('img');
      origImg.src = entry.cachedDataUrl || entry.img.currentSrc || entry.img.src || '';
      origPane.appendChild(origImg);

      const beadPane = document.createElement('div');
      beadPane.className = 'pane';
      beadPane.style.cursor = 'pointer';
      const copyCanvas = document.createElement('canvas');
      copyCanvas.width = entry.canvas.width;
      copyCanvas.height = entry.canvas.height;
      const ctx = copyCanvas.getContext('2d');
      if (ctx) ctx.drawImage(entry.canvas, 0, 0);
      beadPane.appendChild(copyCanvas);
      beadPane.addEventListener('click', () => openEntryInStudio(entry));

      pair.appendChild(origPane);
      pair.appendChild(beadPane);

      const foot = document.createElement('div');
      foot.className = 'foot';

      const badge = document.createElement('div');
      badge.className = 'badge';
      const accent = document.createElement('span');
      accent.textContent = entry.pattern.layoutSummary + ' ';
      badge.appendChild(accent);
      badge.appendChild(
        document.createTextNode(`${entry.pattern.gridW}×${entry.pattern.gridH} · ${entry.pattern.colorCount}c`)
      );

      const acts = document.createElement('div');
      acts.className = 'acts';

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.className = 'act';
      minusBtn.textContent = '−';
      minusBtn.title = 'Lower detail (fewer boards)';
      minusBtn.addEventListener('click', () => {
        entry.detailOffset = Math.max(-3, (entry.detailOffset || 0) - 1);
        entry.renderedKey = '';
        entry.pattern = null;
        enqueueRender(entry);
      });

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'act';
      plusBtn.textContent = '+';
      plusBtn.title = 'Increase detail (more boards)';
      plusBtn.addEventListener('click', () => {
        entry.detailOffset = Math.min(5, (entry.detailOffset || 0) + 1);
        entry.renderedKey = '';
        entry.pattern = null;
        enqueueRender(entry);
      });

      const studioBtn = document.createElement('button');
      studioBtn.type = 'button';
      studioBtn.className = 'act act-primary';
      studioBtn.textContent = 'Studio';
      studioBtn.addEventListener('click', () => openEntryInStudio(entry));

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'act';
      saveBtn.textContent = 'Save';
      saveBtn.addEventListener('click', () => saveEntryQuick(entry));

      acts.appendChild(minusBtn);
      acts.appendChild(plusBtn);
      acts.appendChild(studioBtn);
      acts.appendChild(saveBtn);

      foot.appendChild(badge);
      foot.appendChild(acts);

      card.appendChild(pair);
      card.appendChild(foot);
      cleanGridEl.appendChild(card);
    }
  }

  function applyViewModeClasses() {
    document.documentElement.classList.toggle('fbs-disabled', !settings.enabled);
    document.documentElement.classList.toggle('fbs-clean-grid', !!settings.cleanGrid);
    renderCleanOverlay();
    for (const entry of activeEntries) {
      entry.wrap.classList.toggle('fbs-mode-beads-only', settings.viewMode === 'beads-only');
      entry.wrap.classList.toggle('fbs-mode-expanded', settings.viewMode === 'expanded');
      const card = entry.wrap.closest('[data-docid], [data-id], .isv-r');
      if (card) {
        card.classList.toggle('fbs-expanded-card', settings.enabled && settings.viewMode === 'expanded');
      }
    }
  }

  function createHoverPreview() {
    if (hoverPreviewEl) return;
    const host = document.createElement('div');
    host.id = 'fbs-hover-host';
    host.style.cssText = 'position:fixed;z-index:2147483645;pointer-events:none;display:none;left:0;top:0;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      .card {
        background: rgba(15, 23, 42, 0.96);
        border: 1px solid rgba(56, 189, 248, 0.55);
        border-radius: 12px;
        padding: 10px;
        box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
        font-family: ui-sans-serif, system-ui, sans-serif;
        color: #f8fafc;
        max-width: 340px;
        backdrop-filter: blur(8px);
      }
      canvas {
        display: block;
        max-width: 316px;
        max-height: 290px;
        border-radius: 6px;
        background: #0b0f19;
      }
      .meta {
        margin-top: 7px;
        font-size: 11px;
        color: #cbd5e1;
        display: flex;
        justify-content: space-between;
        gap: 10px;
      }
      .meta strong { color: #38bdf8; }
      .hint { font-size: 10px; color: #94a3b8; margin-top: 3px; }
    `;

    const card = document.createElement('div');
    card.className = 'card';
    hoverPreviewCanvas = document.createElement('canvas');
    hoverPreviewLabel = document.createElement('div');
    hoverPreviewLabel.className = 'meta';
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'Click bead render to open Studio & save quadrants/pairs';

    card.appendChild(hoverPreviewCanvas);
    card.appendChild(hoverPreviewLabel);
    card.appendChild(hint);
    shadow.appendChild(style);
    shadow.appendChild(card);
    document.body.appendChild(host);
    hoverPreviewEl = host;
  }

  function showHoverPreview(entry, clientX, clientY) {
    if (!entry.pattern || !settings.enabled) return;
    createHoverPreview();
    if (currentHoverEntry !== entry) {
      currentHoverEntry = entry;
      const cellSize = Math.max(4, Math.min(12, Math.floor(300 / Math.max(entry.pattern.gridW, entry.pattern.gridH))));
      Engine.renderPatternToCanvas(entry.pattern, hoverPreviewCanvas, {
        cellSize,
        beadStyle: settings.beadStyle,
        background: '#0F172A',
        showGrid: cellSize >= 8,
        showCodes: false,
        showBoardLines: entry.pattern.boardCount > 1,
        showTileBadges: entry.pattern.boardCount > 1,
        lightweight: cellSize < 6,
      });
      hoverPreviewLabel.replaceChildren();
      const left = document.createElement('span');
      left.textContent = `${entry.pattern.gridW}×${entry.pattern.gridH} beads · ${entry.pattern.colorCount} colors`;
      const right = document.createElement('strong');
      right.textContent = entry.pattern.layoutSummary;
      hoverPreviewLabel.appendChild(left);
      hoverPreviewLabel.appendChild(right);
    }

    const pad = 18;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    hoverPreviewEl.style.display = 'block';
    const w = hoverPreviewEl.offsetWidth || 320;
    const h = hoverPreviewEl.offsetHeight || 280;
    let x = clientX + pad;
    let y = clientY - h / 2;
    if (x + w > vw - 10) x = Math.max(10, clientX - w - pad);
    if (y < 10) y = 10;
    if (y + h > vh - 10) y = Math.max(10, vh - h - 10);
    hoverPreviewEl.style.left = `${x}px`;
    hoverPreviewEl.style.top = `${y}px`;
  }

  function hideHoverPreview() {
    if (hoverPreviewEl) hoverPreviewEl.style.display = 'none';
    currentHoverEntry = null;
  }

  async function openEntryInStudio(entry) {
    hideHoverPreview();
    const src = entry.img.currentSrc || entry.img.src || '';
    let dataUrl = entry.cachedDataUrl || (src.startsWith('data:image/') ? src : null);
    if (!dataUrl && src) {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'FETCH_IMAGE_DATA_URL', url: src });
        if (res && res.ok) {
          dataUrl = res.dataUrl;
          entry.cachedDataUrl = dataUrl;
        }
      } catch (_) {
        // continue with URL only
      }
    }

    try {
      await chrome.runtime.sendMessage({
        type: 'OPEN_STUDIO',
        payload: {
          title: entry.title,
          sourceUrl: entry.highResUrl || src,
          thumbnailUrl: src,
          dataUrl,
          settings: { ...settings },
          createdAt: Date.now(),
        },
      });
    } catch (err) {
      console.warn('Fuse Bead Studio: failed to open Studio', err);
    }
  }

  async function saveEntryQuick(entry) {
    if (!entry.pattern) return;
    if (entry.pattern.boardCount > 1) {
      await Exporter.downloadAllTilesAsZip(entry.pattern, {
        title: entry.title,
        beadStyle: settings.beadStyle,
        showCodes: true,
        lightPrint: true,
        skipBlankBoards: false,
      });
    } else {
      await Exporter.downloadOverviewPng(entry.pattern, {
        title: entry.title,
        beadStyle: settings.beadStyle,
        showCodes: true,
        lightPrint: true,
      });
    }
  }

  function attachToImage(img) {
    const parent = img.parentElement;
    if (!parent) return;

    img.dataset.fbsAttached = '1';
    const meta = extractResultMeta(img);

    const wrap = document.createElement('div');
    wrap.className = 'fbs-pair-wrap';
    if (settings.viewMode === 'beads-only') wrap.classList.add('fbs-mode-beads-only');
    if (settings.viewMode === 'expanded') wrap.classList.add('fbs-mode-expanded');

    const origSlot = document.createElement('div');
    origSlot.className = 'fbs-orig-slot';

    const beadSlot = document.createElement('div');
    beadSlot.className = 'fbs-bead-slot';
    beadSlot.setAttribute('role', 'button');
    beadSlot.setAttribute('tabindex', '0');
    beadSlot.setAttribute('title', 'Click to open in Fuse Bead Studio');

    const loading = document.createElement('div');
    loading.className = 'fbs-loading';
    loading.textContent = 'Beading…';

    const canvas = document.createElement('canvas');
    canvas.className = 'fbs-bead-canvas';
    canvas.style.display = 'none';

    const badge = document.createElement('div');
    badge.className = 'fbs-badge';
    badge.style.display = 'none';

    const actions = document.createElement('div');
    actions.className = 'fbs-actions';

    const detailDownBtn = document.createElement('button');
    detailDownBtn.type = 'button';
    detailDownBtn.className = 'fbs-btn';
    detailDownBtn.textContent = '−';
    detailDownBtn.title = 'Lower detail (fewer boards) for this image';

    const detailUpBtn = document.createElement('button');
    detailUpBtn.type = 'button';
    detailUpBtn.className = 'fbs-btn';
    detailUpBtn.textContent = '+';
    detailUpBtn.title = 'Increase detail (more boards) for this image';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'fbs-btn fbs-btn-primary';
    editBtn.textContent = 'Studio';
    editBtn.title = 'Open full pattern editor & board splitter';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'fbs-btn';
    saveBtn.textContent = 'Save';
    saveBtn.title = 'Save PNG or multi-board ZIP';

    actions.appendChild(detailDownBtn);
    actions.appendChild(detailUpBtn);
    actions.appendChild(editBtn);
    actions.appendChild(saveBtn);

    beadSlot.appendChild(loading);
    beadSlot.appendChild(canvas);
    beadSlot.appendChild(badge);
    beadSlot.appendChild(actions);

    parent.insertBefore(wrap, img);
    origSlot.appendChild(img);
    wrap.appendChild(origSlot);
    wrap.appendChild(beadSlot);

    const entry = {
      img,
      wrap,
      origSlot,
      beadSlot,
      loading,
      canvas,
      badge,
      saveBtn,
      title: meta.title,
      highResUrl: meta.highResUrl,
      sourceUrl: img.currentSrc || img.src || '',
      cachedDataUrl: null,
      pattern: null,
      renderedKey: '',
      detailOffset: 0,
      inView: true,
    };

    const stopNav = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    };

    const adjustDetail = (delta) => {
      const nextOffset = Math.max(-3, Math.min(5, entry.detailOffset + delta));
      if (nextOffset === entry.detailOffset) return;
      entry.detailOffset = nextOffset;
      entry.renderedKey = '';
      entry.pattern = null;
      entry.loading.style.display = 'block';
      enqueueRender(entry);
    };

    detailDownBtn.addEventListener('click', (e) => {
      stopNav(e);
      adjustDetail(-1);
    });

    detailUpBtn.addEventListener('click', (e) => {
      stopNav(e);
      adjustDetail(1);
    });

    beadSlot.addEventListener('click', (e) => {
      stopNav(e);
      openEntryInStudio(entry);
    });

    beadSlot.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        stopNav(e);
        openEntryInStudio(entry);
      }
    });

    editBtn.addEventListener('click', (e) => {
      stopNav(e);
      openEntryInStudio(entry);
    });

    saveBtn.addEventListener('click', (e) => {
      stopNav(e);
      saveEntryQuick(entry);
    });

    beadSlot.addEventListener('mouseenter', (e) => showHoverPreview(entry, e.clientX, e.clientY));
    beadSlot.addEventListener('mousemove', (e) => {
      if (entry.pattern) showHoverPreview(entry, e.clientX, e.clientY);
    });
    beadSlot.addEventListener('mouseleave', () => hideHoverPreview());

    activeEntries.push(entry);

    if (intersectionObserver) {
      intersectionObserver.observe(wrap);
    }

    if (settings.enabled) {
      enqueueRender(entry);
    }
  }

  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const el = new Image();
      if (!src.startsWith('data:')) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = src;
    });
  }

  async function resolveReadableImage(entry) {
    const src = entry.img.currentSrc || entry.img.src || entry.sourceUrl;
    if (!src) throw new Error('No source');

    // 1. Direct data URL (zero network, zero CORS!)
    if (src.startsWith('data:image/')) {
      entry.cachedDataUrl = src;
      return await loadImageElement(src);
    }

    // 2. Cached data URL from earlier render
    if (entry.cachedDataUrl) {
      return await loadImageElement(entry.cachedDataUrl);
    }

    // 3. Try background service-worker proxy to avoid canvas CORS tainting
    try {
      const res = await chrome.runtime.sendMessage({ type: 'FETCH_IMAGE_DATA_URL', url: src });
      if (res && res.ok && res.dataUrl) {
        entry.cachedDataUrl = res.dataUrl;
        return await loadImageElement(res.dataUrl);
      }
    } catch (_) {
      // fall through
    }

    // 4. Fallback: try direct CORS load
    return await loadImageElement(src);
  }

  function enqueueRender(entry) {
    const key = `${settingsHash(settings)}|d${entry.detailOffset || 0}`;
    if (entry.renderedKey === key && entry.pattern) return;
    if (renderQueue.includes(entry)) return;
    // Prioritize in-viewport entries
    if (entry.inView) {
      renderQueue.unshift(entry);
    } else {
      renderQueue.push(entry);
    }
    pumpQueue();
  }

  function pumpQueue() {
    if (!settings.enabled) return;
    while (activeWorkers < MAX_CONCURRENCY && renderQueue.length > 0) {
      const entry = renderQueue.shift();
      if (!entry.wrap.isConnected) continue;
      activeWorkers++;
      processEntry(entry).finally(() => {
        activeWorkers--;
        pumpQueue();
      });
    }
  }

  async function processEntry(entry) {
    const myVersion = settingsVersion;
    const key = `${settingsHash(settings)}|d${entry.detailOffset || 0}`;
    if (entry.renderedKey === key && entry.pattern) return;

    try {
      const srcImg = await resolveReadableImage(entry);
      if (myVersion !== settingsVersion || !settings.enabled) return;

      const effectiveSettings =
        entry.detailOffset && entry.detailOffset !== 0
          ? {
              ...settings,
              maxBoards: Math.max(1, Math.min(12, settings.maxBoards + entry.detailOffset)),
              boardLayout: 'auto',
            }
          : settings;
      const pattern = Engine.convertImageToBeadPattern(srcImg, effectiveSettings);
      entry.pattern = pattern;
      entry.renderedKey = key;

      const cellSize = Math.max(3, Math.min(8, Math.floor(200 / Math.max(pattern.gridW, pattern.gridH))));

      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          Engine.renderPatternToCanvas(pattern, entry.canvas, {
            cellSize,
            beadStyle: settings.beadStyle,
            background: '#121622',
            showGrid: false,
            showCodes: false,
            showBoardLines: pattern.boardCount > 1,
            showTileBadges: pattern.boardCount > 1,
            lightweight: true,
          });
          entry.canvas.style.display = 'block';
          entry.loading.style.display = 'none';

          entry.badge.style.display = 'block';
          entry.badge.replaceChildren();
          const layoutSpan = document.createElement('span');
          layoutSpan.className = 'fbs-badge-accent';
          layoutSpan.textContent =
            pattern.boardCount > 1 ? `${pattern.cols}×${pattern.rows} ` : '1B ';
          const dimSpan = document.createElement('span');
          dimSpan.textContent = `${pattern.gridW}×${pattern.gridH} · ${pattern.colorCount}c`;
          entry.badge.appendChild(layoutSpan);
          entry.badge.appendChild(dimSpan);

          entry.saveBtn.textContent = pattern.boardCount > 1 ? 'ZIP' : 'Save';
          entry.saveBtn.title =
            pattern.boardCount > 1
              ? `Save ${pattern.layoutSummary} as ZIP bundle`
              : 'Save pattern PNG';
          if (settings.cleanGrid) renderCleanOverlay();
          resolve();
        });
      });

      if (globalThis.scheduler && globalThis.scheduler.yield) {
        await globalThis.scheduler.yield();
      }
    } catch (_) {
      entry.loading.textContent = 'Click to load';
    }
  }

  function scanPage() {
    if (!isGoogleImagesPage()) return;

    // Remove detached entries
    activeEntries = activeEntries.filter((e) => e.wrap.isConnected);

    const imgs = document.querySelectorAll('img');
    const candidates = [];
    for (let i = 0; i < imgs.length; i++) {
      if (isCandidateImage(imgs[i])) {
        candidates.push(imgs[i]);
      }
    }

    if (candidates.length === 0) return;

    // Batch attach with requestAnimationFrame to stay smooth
    const BATCH = 10;
    let idx = 0;
    function attachBatch() {
      const end = Math.min(candidates.length, idx + BATCH);
      for (; idx < end; idx++) {
        if (isCandidateImage(candidates[idx])) {
          attachToImage(candidates[idx]);
        }
      }
      if (idx < candidates.length) {
        requestAnimationFrame(attachBatch);
      }
    }
    requestAnimationFrame(attachBatch);
  }

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanPage, 220);
  }

  function triggerRerenderAll() {
    settingsVersion++;
    renderQueue = [];
    applyViewModeClasses();
    if (!settings.enabled) {
      hideHoverPreview();
      return;
    }
    for (const entry of activeEntries) {
      entry.renderedKey = '';
      if (entry.inView) {
        renderQueue.unshift(entry);
      } else {
        renderQueue.push(entry);
      }
    }
    pumpQueue();
  }

  function syncToolbarUI() {
    if (!toolbarRefs) return;
    toolbarRefs.enabledToggle.checked = settings.enabled;
    const sizeKey = `${settings.boardWidth}x${settings.boardHeight}`;
    const sel = toolbarRefs.boardPreset;
    let customOpt = sel.querySelector('option[data-fbs-custom="1"]');
    const hasPreset = Array.from(sel.options).some(
      (opt) => opt.dataset.fbsCustom !== '1' && opt.value === sizeKey
    );
    if (!hasPreset) {
      if (!customOpt) {
        customOpt = document.createElement('option');
        customOpt.dataset.fbsCustom = '1';
        sel.appendChild(customOpt);
      }
      customOpt.value = sizeKey;
      customOpt.textContent = `${settings.boardWidth}×${settings.boardHeight} (Custom)`;
    } else if (customOpt) {
      customOpt.remove();
    }
    sel.value = sizeKey;
    toolbarRefs.maxBoards.value = String(settings.maxBoards);
    toolbarRefs.palette.value = settings.paletteId;
    toolbarRefs.dither.value = settings.dither;
    toolbarRefs.viewMode.value = settings.viewMode;
    toolbarRefs.bgRemove.checked = settings.bgRemove;
    toolbarRefs.cleanGrid.checked = !!settings.cleanGrid;
    toolbarRefs.pill.classList.toggle('collapsed', toolbarRefs.collapsed);
  }

  async function updateSettings(partial) {
    settings = await Storage.save(partial);
    syncToolbarUI();
    triggerRerenderAll();
  }

  function mountFloatingToolbar() {
    if (document.getElementById('fbs-shadow-host')) return;
    const host = document.createElement('div');
    host.id = 'fbs-shadow-host';
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483644;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
      .bar {
        display: flex;
        align-items: center;
        gap: 8px;
        background: rgba(15, 23, 42, 0.94);
        border: 1px solid rgba(56, 189, 248, 0.45);
        border-radius: 14px;
        padding: 8px 12px;
        color: #f8fafc;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.48);
        backdrop-filter: blur(10px);
        flex-wrap: nowrap;
        max-width: min(96vw, 1080px);
        overflow-x: auto;
      }
      .bar.collapsed .controls { display: none; }
      .brand {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 800;
        font-size: 12px;
        color: #38bdf8;
        cursor: pointer;
        user-select: none;
        padding-right: 4px;
      }
      .dot {
        width: 10px; height: 10px; border-radius: 50%;
        background: radial-gradient(circle, #0f172a 32%, #38bdf8 36%, #f43f5e 100%);
      }
      .controls {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      label {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11px;
        color: #cbd5e1;
        font-weight: 600;
      }
      select {
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #475569;
        border-radius: 7px;
        padding: 4px 6px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }
      select:focus { outline: 2px solid #38bdf8; outline-offset: 1px; }
      input[type="checkbox"] { accent-color: #38bdf8; cursor: pointer; }
      button.studio-btn {
        background: #0284c7;
        color: #fff;
        border: 0;
        border-radius: 7px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      button.studio-btn:hover { background: #0ea5e9; }
      button.collapse-btn {
        background: transparent;
        border: 1px solid #475569;
        color: #cbd5e1;
        border-radius: 6px;
        padding: 2px 6px;
        font-size: 11px;
        cursor: pointer;
      }
      button.collapse-btn:hover { color: #fff; border-color: #94a3b8; }
    `;

    const pill = document.createElement('div');
    pill.className = 'bar';

    const brand = document.createElement('div');
    brand.className = 'brand';
    const dot = document.createElement('span');
    dot.className = 'dot';
    const brandText = document.createElement('span');
    brandText.textContent = 'Fuse Beads';
    brand.appendChild(dot);
    brand.appendChild(brandText);

    const enabledWrap = document.createElement('label');
    const enabledToggle = document.createElement('input');
    enabledToggle.type = 'checkbox';
    const enabledText = document.createElement('span');
    enabledText.textContent = 'On';
    enabledWrap.appendChild(enabledToggle);
    enabledWrap.appendChild(enabledText);

    const controls = document.createElement('div');
    controls.className = 'controls';

    const makeSelect = (labelText, options) => {
      const lbl = document.createElement('label');
      const sp = document.createElement('span');
      sp.textContent = labelText;
      const sel = document.createElement('select');
      for (const [val, text] of options) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = text;
        sel.appendChild(opt);
      }
      lbl.appendChild(sp);
      lbl.appendChild(sel);
      return { lbl, sel };
    };

    const boardPreset = makeSelect('Board', Palettes.BOARD_PRESETS.map((p) => [`${p.w}x${p.h}`, `${p.w}×${p.h}`]));
    const maxBoards = makeSelect('Max Boards', [
      ['1', '1 (Single)'],
      ['2', '2 (Pair)'],
      ['4', '4 (Quadrants)'],
      ['6', '6 (3×2)'],
      ['9', '9 (3×3)'],
    ]);
    const palette = makeSelect('Palette', Palettes.PALETTE_LIST.map((p) => [p.id, p.shortName]));
    const dither = makeSelect('Dither', [
      ['none', 'Solid'],
      ['floyd', 'Floyd'],
      ['bayer', 'Bayer'],
    ]);
    const viewMode = makeSelect('View', [
      ['split', 'Side-by-Side'],
      ['expanded', 'Wide Pair'],
      ['beads-only', 'Beads Only'],
    ]);

    const bgWrap = document.createElement('label');
    const bgRemove = document.createElement('input');
    bgRemove.type = 'checkbox';
    const bgText = document.createElement('span');
    bgText.textContent = 'Trim BG';
    bgWrap.appendChild(bgRemove);
    bgWrap.appendChild(bgText);

    const cleanWrap = document.createElement('label');
    cleanWrap.title = 'Hide source links, titles, and sponsored blocks for a cleaner grid';
    const cleanGrid = document.createElement('input');
    cleanGrid.type = 'checkbox';
    const cleanText = document.createElement('span');
    cleanText.textContent = 'Clean';
    cleanWrap.appendChild(cleanGrid);
    cleanWrap.appendChild(cleanText);

    const studioBtn = document.createElement('button');
    studioBtn.type = 'button';
    studioBtn.className = 'studio-btn';
    studioBtn.textContent = 'Open Studio';

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'collapse-btn';
    collapseBtn.textContent = '–';
    collapseBtn.title = 'Minimize / Expand bar';

    controls.appendChild(boardPreset.lbl);
    controls.appendChild(maxBoards.lbl);
    controls.appendChild(palette.lbl);
    controls.appendChild(dither.lbl);
    controls.appendChild(viewMode.lbl);
    controls.appendChild(bgWrap);
    controls.appendChild(cleanWrap);
    controls.appendChild(studioBtn);

    pill.appendChild(brand);
    pill.appendChild(enabledWrap);
    pill.appendChild(controls);
    pill.appendChild(collapseBtn);

    shadow.appendChild(style);
    shadow.appendChild(pill);
    document.body.appendChild(host);

    toolbarRefs = {
      host,
      pill,
      enabledToggle,
      boardPreset: boardPreset.sel,
      maxBoards: maxBoards.sel,
      palette: palette.sel,
      dither: dither.sel,
      viewMode: viewMode.sel,
      bgRemove,
      cleanGrid,
      collapsed: false,
    };

    enabledToggle.addEventListener('change', () => updateSettings({ enabled: enabledToggle.checked }));
    boardPreset.sel.addEventListener('change', () => {
      const [w, h] = boardPreset.sel.value.split('x').map((n) => parseInt(n, 10));
      updateSettings({ boardWidth: w, boardHeight: h });
    });
    maxBoards.sel.addEventListener('change', () => updateSettings({ maxBoards: parseInt(maxBoards.sel.value, 10) }));
    palette.sel.addEventListener('change', () => updateSettings({ paletteId: palette.sel.value }));
    dither.sel.addEventListener('change', () => updateSettings({ dither: dither.sel.value }));
    viewMode.sel.addEventListener('change', () => updateSettings({ viewMode: viewMode.sel.value }));
    bgRemove.addEventListener('change', () => updateSettings({ bgRemove: bgRemove.checked }));
    cleanGrid.addEventListener('change', () => updateSettings({ cleanGrid: cleanGrid.checked }));
    studioBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_STUDIO_EMPTY' }).catch(() => {});
    });

    const toggleCollapse = () => {
      toolbarRefs.collapsed = !toolbarRefs.collapsed;
      collapseBtn.textContent = toolbarRefs.collapsed ? '+' : '–';
      syncToolbarUI();
    };
    collapseBtn.addEventListener('click', toggleCollapse);
    brand.addEventListener('click', toggleCollapse);

    syncToolbarUI();
  }

  function unmountToolbarIfNotImages() {
    const host = document.getElementById('fbs-shadow-host');
    if (host && !isGoogleImagesPage()) {
      host.remove();
      toolbarRefs = null;
    }
  }

  function setupObservers() {
    if ('IntersectionObserver' in globalThis) {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const io of entries) {
            const match = activeEntries.find((e) => e.wrap === io.target);
            if (match) {
              match.inView = io.isIntersecting;
              if (io.isIntersecting && settings.enabled && !match.pattern) {
                enqueueRender(match);
              }
            }
          }
        },
        { rootMargin: '300px 0px' }
      );
    }

    mutationObserver = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        if (isGoogleImagesPage()) {
          mountFloatingToolbar();
          scheduleScan();
        } else {
          unmountToolbarIfNotImages();
        }
        return;
      }
      if (isGoogleImagesPage()) {
        scheduleScan();
      }
    });

    mutationObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  async function init() {
    settings = await Storage.load();
    Storage.onChange((next) => {
      settings = next;
      syncToolbarUI();
      triggerRerenderAll();
    });

    setupObservers();
    if (isGoogleImagesPage()) {
      document.documentElement.classList.toggle('fbs-disabled', !settings.enabled);
      mountFloatingToolbar();
      scanPage();
      // Secondary scans for lazy-loaded Google Images thumbnails
      setTimeout(scanPage, 900);
      setTimeout(scanPage, 2200);
    }
  }

  init();
})();
