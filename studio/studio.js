/**
 * Fuse Bead Studio — Full-page Pattern Editor & Quadrant/Pair Exporter
 * Works both inside the Chrome Extension AND standalone on a Synology NAS.
 */
'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const Palettes = globalThis.FuseBeadPalettes;
  const Storage = globalThis.FuseBeadStorage;
  const Engine = globalThis.FuseBeadEngine;
  const Exporter = globalThis.FuseBeadExporter;

  const isExtension =
    typeof chrome !== 'undefined' &&
    chrome.runtime &&
    typeof chrome.runtime.getURL === 'function';

  const els = {
    patternTitle: document.getElementById('patternTitle'),
    fileInput: document.getElementById('fileInput'),
    uploadBtn: document.getElementById('uploadBtn'),
    pasteUrlBtn: document.getElementById('pasteUrlBtn'),
    demoBtn: document.getElementById('demoBtn'),
    printBtn: document.getElementById('printBtn'),
    saveOverviewBtn: document.getElementById('saveOverviewBtn'),
    saveZipBtn: document.getElementById('saveZipBtn'),

    highResBanner: document.getElementById('highResBanner'),
    loadHighResBtn: document.getElementById('loadHighResBtn'),
    dismissBannerBtn: document.getElementById('dismissBannerBtn'),

    boardPreset: document.getElementById('boardPreset'),
    boardW: document.getElementById('boardW'),
    boardH: document.getElementById('boardH'),
    maxBoards: document.getElementById('maxBoards'),
    boardLayout: document.getElementById('boardLayout'),
    paletteId: document.getElementById('paletteId'),
    dither: document.getElementById('dither'),
    maxColors: document.getElementById('maxColors'),
    bgRemove: document.getElementById('bgRemove'),
    bgTolerance: document.getElementById('bgTolerance'),
    bgTolVal: document.getElementById('bgTolVal'),
    trimMargin: document.getElementById('trimMargin'),
    brightness: document.getElementById('brightness'),
    contrast: document.getElementById('contrast'),
    saturation: document.getElementById('saturation'),
    briVal: document.getElementById('briVal'),
    conVal: document.getElementById('conVal'),
    satVal: document.getElementById('satVal'),
    resetAdjBtn: document.getElementById('resetAdjBtn'),
    beadStyle: document.getElementById('beadStyle'),
    showGrid: document.getElementById('showGrid'),
    showBoardLines: document.getElementById('showBoardLines'),
    showCodes: document.getElementById('showCodes'),
    lightPrint: document.getElementById('lightPrint'),
    skipBlankBoards: document.getElementById('skipBlankBoards'),

    tabs: Array.from(document.querySelectorAll('.tab')),
    tools: Array.from(document.querySelectorAll('.tool[data-tool]')),
    undoBtn: document.getElementById('undoBtn'),
    redoBtn: document.getElementById('redoBtn'),
    zoomOutBtn: document.getElementById('zoomOutBtn'),
    zoomInBtn: document.getElementById('zoomInBtn'),
    zoomLabel: document.getElementById('zoomLabel'),

    statsText: document.getElementById('statsText'),
    hoverCoord: document.getElementById('hoverCoord'),
    viewport: document.getElementById('viewport'),
    emptyDrop: document.getElementById('emptyDrop'),
    overviewStage: document.getElementById('overviewStage'),
    mainCanvas: document.getElementById('mainCanvas'),
    compareStage: document.getElementById('compareStage'),
    compareOriginalImg: document.getElementById('compareOriginalImg'),
    compareBeadCanvas: document.getElementById('compareBeadCanvas'),
    tilesStage: document.getElementById('tilesStage'),
    tilesTitle: document.getElementById('tilesTitle'),
    tilesSubtitle: document.getElementById('tilesSubtitle'),
    tilesGrid: document.getElementById('tilesGrid'),
    downloadAllIndividualBtn: document.getElementById('downloadAllIndividualBtn'),
    downloadTilesZipBtn: document.getElementById('downloadTilesZipBtn'),

    bomMeta: document.getElementById('bomMeta'),
    bomList: document.getElementById('bomList'),
    exportCsvBtn: document.getElementById('exportCsvBtn'),
    activeSwatch: document.getElementById('activeSwatch'),
    activeColorCode: document.getElementById('activeColorCode'),
    activeColorName: document.getElementById('activeColorName'),
    clearHighlightBtn: document.getElementById('clearHighlightBtn'),
    paletteSwatches: document.getElementById('paletteSwatches'),

    urlDialog: document.getElementById('urlDialog'),
    urlForm: document.getElementById('urlForm'),
    urlInput: document.getElementById('urlInput'),
    urlCancelBtn: document.getElementById('urlCancelBtn'),
    toast: document.getElementById('toast'),
  };

  let settings = await Storage.load();
  let sourceImage = null;
  let sourceDataUrl = '';
  let highResCandidateUrl = '';
  let pattern = null;
  let currentView = 'overview'; // 'overview' | 'compare' | 'tiles'
  let currentTool = 'view'; // 'view' | 'paint' | 'erase' | 'pick'
  let cellSize = 18;
  let highlightCode = null;
  let activeBrushColor = null;
  let undoStack = [];
  let redoStack = [];
  let isPointerDown = false;
  let strokeSnapshot = null;
  let toastTimer = null;
  let lightPrint = true;
  let skipBlankBoards = false;

  // Populate dropdowns
  for (const p of Palettes.BOARD_PRESETS) {
    const opt = document.createElement('option');
    opt.value = `${p.w}x${p.h}`;
    opt.textContent = p.label;
    els.boardPreset.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = 'custom';
  customOpt.textContent = 'Custom Size';
  els.boardPreset.appendChild(customOpt);

  for (const pal of Palettes.PALETTE_LIST) {
    const opt = document.createElement('option');
    opt.value = pal.id;
    opt.textContent = pal.name;
    els.paletteId.appendChild(opt);
  }

  function showToast(msg, ms = 2400) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, ms);
  }

  function syncControlsFromSettings() {
    els.boardW.value = String(settings.boardWidth);
    els.boardH.value = String(settings.boardHeight);
    const key = `${settings.boardWidth}x${settings.boardHeight}`;
    const hasPreset = Palettes.BOARD_PRESETS.some((p) => `${p.w}x${p.h}` === key);
    els.boardPreset.value = hasPreset ? key : 'custom';

    els.maxBoards.value = String(settings.maxBoards);
    els.boardLayout.value = settings.boardLayout || 'auto';
    els.paletteId.value = settings.paletteId;
    els.dither.value = settings.dither;
    els.maxColors.value = String(settings.maxColors || 0);
    els.bgRemove.checked = !!settings.bgRemove;
    els.bgTolerance.value = String(settings.bgTolerance ?? 28);
    els.bgTolVal.textContent = String(settings.bgTolerance ?? 28);
    els.trimMargin.checked = !!settings.trimMargin;
    els.brightness.value = String(settings.brightness ?? 0);
    els.contrast.value = String(settings.contrast ?? 10);
    els.saturation.value = String(settings.saturation ?? 12);
    els.briVal.textContent = String(settings.brightness ?? 0);
    els.conVal.textContent = String(settings.contrast ?? 10);
    els.satVal.textContent = String(settings.saturation ?? 12);
    els.beadStyle.value = settings.beadStyle || 'round';
    els.showGrid.checked = settings.showGrid !== false;
    els.showBoardLines.checked = settings.showBoardLines !== false;
    els.showCodes.checked = !!settings.showCodes;
    els.lightPrint.checked = lightPrint;
    els.skipBlankBoards.checked = skipBlankBoards;
    renderPaletteSwatches();
  }

  function renderPaletteSwatches() {
    const pal = Palettes.PALETTES[settings.paletteId] || Palettes.PALETTES.perler;
    els.paletteSwatches.replaceChildren();
    if (!pal.colors || pal.colors.length === 0) {
      const note = document.createElement('span');
      note.style.cssText = 'grid-column:1/-1;font-size:11px;color:#94a3b8;';
      note.textContent = 'Full Color mode — pick colors from the grid or switch to Perler/Artkal/Hama.';
      els.paletteSwatches.appendChild(note);
      return;
    }
    for (const c of pal.colors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-swatch';
      btn.style.background = c.hex;
      btn.title = `${c.code} ${c.name}`;
      btn.addEventListener('click', () => {
        setActiveBrush(c, false);
        setTool('paint');
      });
      els.paletteSwatches.appendChild(btn);
    }
  }

  function setActiveBrush(color, alsoHighlight) {
    activeBrushColor = color;
    if (alsoHighlight) {
      highlightCode = highlightCode === color.code ? null : color.code;
    }
    els.activeSwatch.style.background = color ? color.hex : 'transparent';
    els.activeColorCode.textContent = color ? color.code : '—';
    els.activeColorName.textContent = color ? color.name : 'No brush selected';
    els.clearHighlightBtn.hidden = !highlightCode;
    renderViews();
    renderBom();
  }

  function setTool(tool) {
    currentTool = tool;
    for (const btn of els.tools) {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    }
    els.mainCanvas.style.cursor =
      tool === 'paint' ? 'cell' : tool === 'erase' ? 'not-allowed' : tool === 'pick' ? 'crosshair' : 'default';
  }

  function setView(view) {
    currentView = view;
    for (const t of els.tabs) {
      t.classList.toggle('active', t.dataset.view === view);
    }
    els.overviewStage.hidden = !pattern || view !== 'overview';
    els.compareStage.hidden = !pattern || view !== 'compare';
    els.tilesStage.hidden = !pattern || view !== 'tiles';
    els.emptyDrop.hidden = !!pattern;
    renderViews();
  }

  function updateUndoButtons() {
    els.undoBtn.disabled = undoStack.length === 0;
    els.redoBtn.disabled = redoStack.length === 0;
  }

  function autoChooseCellSize() {
    if (!pattern) return;
    const vw = Math.max(420, els.viewport.clientWidth - 60);
    const vh = Math.max(360, els.viewport.clientHeight - 60);
    const fit = Math.floor(Math.min(vw / pattern.gridW, vh / pattern.gridH));
    cellSize = Math.max(6, Math.min(28, fit));
    els.zoomLabel.textContent = `${cellSize}px`;
  }

  function rebuildPattern(resetZoom = false) {
    if (!sourceImage) return;
    undoStack = [];
    redoStack = [];
    updateUndoButtons();

    pattern = Engine.convertImageToBeadPattern(sourceImage, settings);
    if (resetZoom) {
      autoChooseCellSize();
    }
    if (!activeBrushColor && pattern.bom.length > 0) {
      activeBrushColor = pattern.bom[0].color;
      els.activeSwatch.style.background = activeBrushColor.hex;
      els.activeColorCode.textContent = activeBrushColor.code;
      els.activeColorName.textContent = activeBrushColor.name;
    }

    els.emptyDrop.hidden = true;
    setView(currentView);
    updateStats();
    renderBom();
    renderViews();
  }

  function updateStats() {
    if (!pattern) {
      els.statsText.textContent = 'Drop or upload an image — or click a bead render on Google Images!';
      return;
    }
    els.statsText.textContent =
      `${pattern.gridW}×${pattern.gridH} beads  ·  ${pattern.layoutSummary} (${pattern.boardW}×${pattern.boardH} each)  ·  ${pattern.totalBeads.toLocaleString()} beads  ·  ${pattern.colorCount} colors  ·  ${pattern.paletteName}`;
  }

  function renderViews() {
    if (!pattern) return;

    const opts = {
      cellSize,
      beadStyle: settings.beadStyle,
      background: '#0f172a',
      highlightCode,
      showGrid: settings.showGrid,
      showCodes: settings.showCodes,
      showBoardLines: settings.showBoardLines && pattern.boardCount > 1,
      showTileBadges: settings.showBoardLines && pattern.boardCount > 1,
    };

    if (currentView === 'overview') {
      Engine.renderPatternToCanvas(pattern, els.mainCanvas, opts);
    } else if (currentView === 'compare') {
      els.compareOriginalImg.src = sourceDataUrl || (sourceImage && sourceImage.src) || '';
      const cmpCell = Math.max(4, Math.min(18, Math.floor(500 / Math.max(pattern.gridW, pattern.gridH))));
      Engine.renderPatternToCanvas(pattern, els.compareBeadCanvas, {
        ...opts,
        cellSize: cmpCell,
        showCodes: false,
      });
    } else if (currentView === 'tiles') {
      renderTilesGrid();
    }
  }

  function renderTilesGrid() {
    if (!pattern) return;
    els.tilesTitle.textContent = `${pattern.layoutSummary} (${pattern.boardCount} Board${pattern.boardCount === 1 ? '' : 's'})`;
    els.tilesSubtitle.textContent =
      pattern.boardCount > 1
        ? `Each ${pattern.boardW}×${pattern.boardH} sheet includes 1–${pattern.boardW} rulers, neighbor stitch labels, and a per-board bead shopping list.`
        : `Single ${pattern.boardW}×${pattern.boardH} pegboard sheet with coordinate rulers and shopping list.`;

    // Match the physical grid arrangement up to 3 columns wide
    const gridCols = Math.min(3, Math.max(1, pattern.cols));
    els.tilesGrid.style.gridTemplateColumns = `repeat(${gridCols}, minmax(240px, 1fr))`;
    els.tilesGrid.replaceChildren();

    const tileCell = Math.max(6, Math.min(14, Math.floor(340 / Math.max(pattern.boardW, pattern.boardH))));

    for (const tile of pattern.tiles) {
      const card = document.createElement('div');
      card.className = 'tile-card' + (tile.isEmpty ? ' is-empty' : '');

      const hdr = document.createElement('div');
      hdr.className = 'tile-card-hdr';
      const h3 = document.createElement('h3');
      h3.textContent = tile.label;
      const meta = document.createElement('span');
      meta.textContent = `${tile.beadCount} beads · ${tile.bom.length}c`;
      hdr.appendChild(h3);
      hdr.appendChild(meta);

      const canvas = document.createElement('canvas');
      Engine.renderTileToCanvas(pattern, tile, canvas, {
        cellSize: tileCell,
        beadStyle: settings.beadStyle,
        background: '#0f172a',
        highlightCode,
        showGrid: true,
        showCodes: false,
        showBoardLines: false,
      });

      const stitchNotes = [];
      if (tile.neighbors.left) stitchNotes.push(`← ${tile.neighbors.left}`);
      if (tile.neighbors.right) stitchNotes.push(`${tile.neighbors.right} →`);
      if (tile.neighbors.top) stitchNotes.push(`↑ ${tile.neighbors.top}`);
      if (tile.neighbors.bottom) stitchNotes.push(`↓ ${tile.neighbors.bottom}`);

      const stitch = document.createElement('div');
      stitch.className = 'tile-stitch-info';
      stitch.textContent =
        stitchNotes.length > 0 ? `Joins: ${stitchNotes.join('  ·  ')}` : 'Standalone board';

      const actions = document.createElement('div');
      actions.className = 'tile-card-actions';

      const dimSpan = document.createElement('span');
      dimSpan.style.cssText = 'font-size:11px;color:#94a3b8;';
      dimSpan.textContent = tile.isEmpty ? 'Blank board' : `${tile.width}×${tile.height} pegboard`;

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-sm btn-primary';
      saveBtn.textContent = `Save ${tile.shortLabel} PNG`;
      saveBtn.addEventListener('click', async () => {
        await Exporter.downloadTilePng(pattern, tile, getExportOpts());
        showToast(`Saved ${tile.label}`);
      });

      actions.appendChild(dimSpan);
      actions.appendChild(saveBtn);

      card.appendChild(hdr);
      card.appendChild(canvas);
      card.appendChild(stitch);
      card.appendChild(actions);
      els.tilesGrid.appendChild(card);
    }
  }

  function renderBom() {
    els.bomList.replaceChildren();
    if (!pattern) return;
    els.bomMeta.textContent = `${pattern.colorCount} colors · ${pattern.totalBeads.toLocaleString()} beads`;
    els.clearHighlightBtn.hidden = !highlightCode;

    for (const entry of pattern.bom) {
      const li = document.createElement('li');
      li.className = 'bom-item' + (highlightCode === entry.color.code ? ' active' : '');
      li.title = 'Click to highlight on board & use as paint brush';

      const chip = document.createElement('span');
      chip.className = 'bom-chip';
      chip.style.background = entry.color.hex;

      const code = document.createElement('span');
      code.className = 'bom-code';
      code.textContent = entry.color.code;

      const name = document.createElement('span');
      name.className = 'bom-name';
      name.textContent = entry.color.name;

      const count = document.createElement('span');
      count.className = 'bom-count';
      count.textContent = String(entry.count);

      li.appendChild(chip);
      li.appendChild(code);
      li.appendChild(name);
      li.appendChild(count);

      li.addEventListener('click', () => {
        setActiveBrush(entry.color, true);
      });

      els.bomList.appendChild(li);
    }
  }

  function getExportOpts() {
    return {
      title: els.patternTitle.value.trim() || 'Fuse Bead Pattern',
      beadStyle: settings.beadStyle,
      showCodes: true,
      lightPrint,
      skipBlankBoards,
    };
  }

  function getCanvasCell(event) {
    if (!pattern) return null;
    const rect = els.mainCanvas.getBoundingClientRect();
    const scaleX = els.mainCanvas.width / rect.width;
    const scaleY = els.mainCanvas.height / rect.height;
    const cx = Math.floor(((event.clientX - rect.left) * scaleX) / cellSize);
    const cy = Math.floor(((event.clientY - rect.top) * scaleY) / cellSize);
    if (cx < 0 || cy < 0 || cx >= pattern.gridW || cy >= pattern.gridH) return null;
    return { x: cx, y: cy, idx: cy * pattern.gridW + cx };
  }

  function applyToolAt(event) {
    const pos = getCanvasCell(event);
    if (!pos || !pattern) return;

    if (currentTool === 'pick') {
      const picked = pattern.cells[pos.idx];
      if (picked) {
        setActiveBrush(picked, false);
        setTool('paint');
        showToast(`Picked ${picked.code} ${picked.name}`);
      }
      return;
    }

    if (currentTool === 'paint') {
      if (!activeBrushColor) return;
      if (pattern.cells[pos.idx] && pattern.cells[pos.idx].code === activeBrushColor.code) return;
      pattern.cells[pos.idx] = activeBrushColor;
      Engine.renderPatternToCanvas(pattern, els.mainCanvas, {
        cellSize,
        beadStyle: settings.beadStyle,
        background: '#0f172a',
        highlightCode,
        showGrid: settings.showGrid,
        showCodes: settings.showCodes,
        showBoardLines: settings.showBoardLines && pattern.boardCount > 1,
        showTileBadges: settings.showBoardLines && pattern.boardCount > 1,
      });
    } else if (currentTool === 'erase') {
      if (!pattern.cells[pos.idx]) return;
      pattern.cells[pos.idx] = null;
      Engine.renderPatternToCanvas(pattern, els.mainCanvas, {
        cellSize,
        beadStyle: settings.beadStyle,
        background: '#0f172a',
        highlightCode,
        showGrid: settings.showGrid,
        showCodes: settings.showCodes,
        showBoardLines: settings.showBoardLines && pattern.boardCount > 1,
        showTileBadges: settings.showBoardLines && pattern.boardCount > 1,
      });
    }
  }

  els.mainCanvas.addEventListener('pointerdown', (e) => {
    if (!pattern || currentTool === 'view') return;
    isPointerDown = true;
    strokeSnapshot = pattern.cells.slice();
    applyToolAt(e);
    if (currentTool === 'pick') {
      isPointerDown = false;
      strokeSnapshot = null;
    }
  });

  window.addEventListener('pointerup', () => {
    if (!isPointerDown || !pattern) return;
    isPointerDown = false;
    if (strokeSnapshot) {
      undoStack.push(strokeSnapshot);
      if (undoStack.length > 30) undoStack.shift();
      redoStack = [];
      strokeSnapshot = null;
      Engine.refreshPatternStats(pattern);
      updateUndoButtons();
      updateStats();
      renderBom();
    }
  });

  els.mainCanvas.addEventListener('pointermove', (e) => {
    const pos = getCanvasCell(e);
    if (pos && pattern) {
      const tileCol = Math.floor(pos.x / pattern.boardW);
      const tileRow = Math.floor(pos.y / pattern.boardH);
      const tile = pattern.tiles[tileRow * pattern.cols + tileCol];
      const lx = (pos.x % pattern.boardW) + 1;
      const ly = (pos.y % pattern.boardH) + 1;
      const cell = pattern.cells[pos.idx];
      const tilePrefix = tile && pattern.boardCount > 1 ? `${tile.shortLabel} ` : '';
      els.hoverCoord.textContent = `${tilePrefix}(${lx}, ${ly})${cell ? ` · ${cell.code} ${cell.name}` : ' · empty'}`;
      if (isPointerDown) applyToolAt(e);
    } else {
      els.hoverCoord.textContent = '';
    }
  });

  els.mainCanvas.addEventListener('pointerleave', () => {
    els.hoverCoord.textContent = '';
  });

  els.undoBtn.addEventListener('click', () => {
    if (!pattern || undoStack.length === 0) return;
    redoStack.push(pattern.cells.slice());
    pattern.cells = undoStack.pop();
    Engine.refreshPatternStats(pattern);
    updateUndoButtons();
    updateStats();
    renderBom();
    renderViews();
  });

  els.redoBtn.addEventListener('click', () => {
    if (!pattern || redoStack.length === 0) return;
    undoStack.push(pattern.cells.slice());
    pattern.cells = redoStack.pop();
    Engine.refreshPatternStats(pattern);
    updateUndoButtons();
    updateStats();
    renderBom();
    renderViews();
  });

  // Persist & re-render helper
  async function updateSettings(patch, resetZoom = false) {
    settings = await Storage.save(patch);
    syncControlsFromSettings();
    rebuildPattern(resetZoom);
  }

  // Bind controls
  els.boardPreset.addEventListener('change', () => {
    if (els.boardPreset.value === 'custom') return;
    const [w, h] = els.boardPreset.value.split('x').map((n) => parseInt(n, 10));
    updateSettings({ boardWidth: w, boardHeight: h }, true);
  });

  const onWh = () => {
    const w = Math.max(5, Math.min(150, parseInt(els.boardW.value, 10) || 29));
    const h = Math.max(5, Math.min(150, parseInt(els.boardH.value, 10) || 29));
    updateSettings({ boardWidth: w, boardHeight: h }, true);
  };
  els.boardW.addEventListener('change', onWh);
  els.boardH.addEventListener('change', onWh);

  els.maxBoards.addEventListener('change', () => updateSettings({ maxBoards: parseInt(els.maxBoards.value, 10) }, true));
  els.boardLayout.addEventListener('change', () => updateSettings({ boardLayout: els.boardLayout.value }, true));
  els.paletteId.addEventListener('change', () => updateSettings({ paletteId: els.paletteId.value }));
  els.dither.addEventListener('change', () => updateSettings({ dither: els.dither.value }));
  els.maxColors.addEventListener('change', () => updateSettings({ maxColors: parseInt(els.maxColors.value, 10) }));
  els.bgRemove.addEventListener('change', () => updateSettings({ bgRemove: els.bgRemove.checked }));
  els.bgTolerance.addEventListener('input', () => {
    els.bgTolVal.textContent = els.bgTolerance.value;
    settings.bgTolerance = parseInt(els.bgTolerance.value, 10);
    rebuildPattern(false);
  });
  els.bgTolerance.addEventListener('change', () => Storage.save({ bgTolerance: parseInt(els.bgTolerance.value, 10) }));
  els.trimMargin.addEventListener('change', () => updateSettings({ trimMargin: els.trimMargin.checked }));

  const bindAdjSlider = (input, valEl, key) => {
    input.addEventListener('input', () => {
      valEl.textContent = input.value;
      settings[key] = parseInt(input.value, 10);
      rebuildPattern(false);
    });
    input.addEventListener('change', () => Storage.save({ [key]: parseInt(input.value, 10) }));
  };
  bindAdjSlider(els.brightness, els.briVal, 'brightness');
  bindAdjSlider(els.contrast, els.conVal, 'contrast');
  bindAdjSlider(els.saturation, els.satVal, 'saturation');

  els.resetAdjBtn.addEventListener('click', () => {
    updateSettings({ brightness: 0, contrast: 0, saturation: 0 });
  });

  els.beadStyle.addEventListener('change', async () => {
    settings = await Storage.save({ beadStyle: els.beadStyle.value });
    renderViews();
  });
  els.showGrid.addEventListener('change', async () => {
    settings = await Storage.save({ showGrid: els.showGrid.checked });
    renderViews();
  });
  els.showBoardLines.addEventListener('change', async () => {
    settings = await Storage.save({ showBoardLines: els.showBoardLines.checked });
    renderViews();
  });
  els.showCodes.addEventListener('change', async () => {
    settings = await Storage.save({ showCodes: els.showCodes.checked });
    if (settings.showCodes && cellSize < 18) {
      cellSize = 20;
      els.zoomLabel.textContent = `${cellSize}px`;
    }
    renderViews();
  });
  els.lightPrint.addEventListener('change', () => { lightPrint = els.lightPrint.checked; });
  els.skipBlankBoards.addEventListener('change', () => { skipBlankBoards = els.skipBlankBoards.checked; });

  els.clearHighlightBtn.addEventListener('click', () => {
    highlightCode = null;
    els.clearHighlightBtn.hidden = true;
    renderBom();
    renderViews();
  });

  els.tabs.forEach((tab) => tab.addEventListener('click', () => setView(tab.dataset.view)));
  els.tools.forEach((btn) => btn.addEventListener('click', () => setTool(btn.dataset.tool)));

  els.zoomInBtn.addEventListener('click', () => {
    cellSize = Math.min(40, cellSize + 2);
    els.zoomLabel.textContent = `${cellSize}px`;
    renderViews();
  });
  els.zoomOutBtn.addEventListener('click', () => {
    cellSize = Math.max(4, cellSize - 2);
    els.zoomLabel.textContent = `${cellSize}px`;
    renderViews();
  });

  // Export actions
  els.saveOverviewBtn.addEventListener('click', async () => {
    if (!pattern) return;
    await Exporter.downloadOverviewPng(pattern, getExportOpts());
    showToast('Saved overview PNG');
  });

  const doZip = async () => {
    if (!pattern) return;
    showToast('Building multi-board ZIP…', 4000);
    await Exporter.downloadAllTilesAsZip(pattern, getExportOpts());
    showToast(`Saved ZIP with ${pattern.boardCount} board${pattern.boardCount === 1 ? '' : 's'} + CSV`);
  };
  els.saveZipBtn.addEventListener('click', doZip);
  els.downloadTilesZipBtn.addEventListener('click', doZip);

  els.downloadAllIndividualBtn.addEventListener('click', async () => {
    if (!pattern) return;
    const opts = getExportOpts();
    let count = 0;
    for (const tile of pattern.tiles) {
      if (skipBlankBoards && tile.isEmpty && pattern.boardCount > 1) continue;
      await Exporter.downloadTilePng(pattern, tile, opts);
      count++;
      await new Promise((r) => setTimeout(r, 180));
    }
    showToast(`Downloaded ${count} board PNG${count === 1 ? '' : 's'}`);
  });

  els.printBtn.addEventListener('click', async () => {
    if (!pattern) return;
    await Exporter.openPrintableSheet(pattern, getExportOpts());
  });

  els.exportCsvBtn.addEventListener('click', () => {
    if (!pattern) return;
    Exporter.downloadBomCsv(pattern, getExportOpts());
    showToast('Saved shopping list CSV');
  });

  // Image loading helpers
  function loadImageFromSrc(src, title) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (!src.startsWith('data:') && !src.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        sourceImage = img;
        sourceDataUrl = src;
        if (title) els.patternTitle.value = title;
        rebuildPattern(true);
        resolve(img);
      };
      img.onerror = () => reject(new Error('Could not load image (it may block cross-origin access).'));
      img.src = src;
    });
  }

  function loadBlobFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = async () => {
      highResCandidateUrl = '';
      els.highResBanner.hidden = true;
      const cleanName = (file.name || 'Uploaded Pattern').replace(/\.[^.]+$/, '');
      await loadImageFromSrc(String(reader.result), cleanName);
      showToast(`Loaded ${file.name}`);
    };
    reader.readAsDataURL(file);
  }

  els.uploadBtn.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', () => {
    if (els.fileInput.files && els.fileInput.files[0]) {
      loadBlobFile(els.fileInput.files[0]);
      els.fileInput.value = '';
    }
  });

  // Drag & drop + Ctrl+V paste
  els.viewport.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.viewport.classList.add('drag-over');
  });
  els.viewport.addEventListener('dragleave', () => els.viewport.classList.remove('drag-over'));
  els.viewport.addEventListener('drop', (e) => {
    e.preventDefault();
    els.viewport.classList.remove('drag-over');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadBlobFile(file);
  });

  window.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          loadBlobFile(blob);
          break;
        }
      }
    }
  });

  // URL dialog
  els.pasteUrlBtn.addEventListener('click', () => {
    els.urlInput.value = '';
    els.urlDialog.showModal();
  });
  els.urlCancelBtn.addEventListener('click', () => els.urlDialog.close());
  els.urlForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = els.urlInput.value.trim();
    els.urlDialog.close();
    if (!url) return;
    try {
      await loadImageFromSrc(url, 'URL Pattern');
      showToast('Image loaded');
    } catch (err) {
      if (isExtension) {
        try {
          const origin = new URL(url).origin + '/*';
          const granted = await chrome.permissions.request({ origins: [origin] });
          if (granted) {
            const res = await chrome.runtime.sendMessage({ type: 'FETCH_IMAGE_DATA_URL', url });
            if (res && res.ok && res.dataUrl) {
              await loadImageFromSrc(res.dataUrl, 'URL Pattern');
              showToast('Image loaded');
              return;
            }
          }
        } catch (_) {
          // fall through
        }
      }
      showToast(err.message || 'Could not load image URL', 3600);
    }
  });

  // Optional High-Res fetch from original website
  els.dismissBannerBtn.addEventListener('click', () => { els.highResBanner.hidden = true; });
  els.loadHighResBtn.addEventListener('click', async () => {
    if (!highResCandidateUrl || !isExtension) return;
    try {
      const origin = new URL(highResCandidateUrl).origin + '/*';
      const granted = await chrome.permissions.request({ origins: [origin] });
      if (!granted) {
        showToast('Permission declined — keeping Google thumbnail.');
        return;
      }
      showToast('Fetching high-resolution original…', 3000);
      const res = await chrome.runtime.sendMessage({
        type: 'FETCH_IMAGE_DATA_URL',
        url: highResCandidateUrl,
      });
      if (res && res.ok && res.dataUrl) {
        await loadImageFromSrc(res.dataUrl, els.patternTitle.value);
        els.highResBanner.hidden = true;
        showToast('Upgraded to high-resolution original!');
      } else {
        showToast('Original site blocked hotlinking — keeping thumbnail.', 3200);
      }
    } catch (_) {
      showToast('Could not fetch original — keeping thumbnail.', 3000);
    }
  });

  // Cute built-in pixel sprite demo so Studio opens immediately with something inspiring
  function generateDemoDataUrl() {
    const art = [
      '........KKKKKK........',
      '......KKRRRRRRKK......',
      '.....KRRWWWWWRRRK.....',
      '....KRRWWWWWWWRRRK....',
      '....KRWWWWWWWWWRRK....',
      '...KRRRRRWWWRRRRRRK...',
      '...KRRRRRRRRRRRRRRK...',
      '...KRRRRRWWWWWRRRRK...',
      '...KRRWWWRRRRRWWWRK...',
      '....KWWWWWWWWWWWWK....',
      '....KWWPPWWWWPPWWK....',
      '....KWKPPWWWWPPKWK....',
      '.....KWKWWWWWWKWK.....',
      '.....KWWWWWWWWWWK.....',
      '......KWWYYYYWWK......',
      '.......KYYYYYYK.......',
      '......KBBBBBBBBK......',
      '.....KBBYYYYYYBBK.....',
      '.....KBBKYYYYKBBK.....',
      '......KK..KK..KK......',
    ];
    const pal = {
      K: '#1E1E22',
      R: '#D62828',
      W: '#F8D4BD',
      P: '#E56C9E',
      Y: '#F5D033',
      B: '#2D52A8',
    };
    const scale = 12;
    const pad = 2;
    const w = (art[0].length + pad * 2) * scale;
    const h = (art.length + pad * 2) * scale;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < art.length; y++) {
      for (let x = 0; x < art[y].length; x++) {
        const ch = art[y][x];
        if (ch !== '.') {
          ctx.fillStyle = pal[ch];
          ctx.fillRect((x + pad) * scale, (y + pad) * scale, scale, scale);
        }
      }
    }
    return c.toDataURL('image/png');
  }

  els.demoBtn.addEventListener('click', async () => {
    highResCandidateUrl = '';
    els.highResBanner.hidden = true;
    await loadImageFromSrc(generateDemoDataUrl(), 'Retro Mushroom Buddy');
    showToast('Loaded demo sprite');
  });

  // Check if opened from Google Images content script or context menu
  syncControlsFromSettings();

  const params = new URLSearchParams(location.search);
  const pendingId = params.get('pending');
  let loadedPending = false;

  if (pendingId && isExtension && chrome.storage && chrome.storage.local) {
    const key = `fbsPending_${pendingId}`;
    try {
      const res = await chrome.storage.local.get(key);
      const payload = res[key];
      if (payload) {
        await chrome.storage.local.remove(key);
        if (payload.settings) {
          settings = { ...settings, ...payload.settings };
          syncControlsFromSettings();
        }
        const initialSrc = payload.dataUrl || payload.thumbnailUrl || payload.sourceUrl;
        if (initialSrc) {
          await loadImageFromSrc(initialSrc, payload.title || 'Google Image Pattern');
          loadedPending = true;
          if (
            payload.sourceUrl &&
            payload.sourceUrl.startsWith('http') &&
            !payload.sourceUrl.includes('encrypted-tbn0.gstatic.com') &&
            payload.sourceUrl !== initialSrc
          ) {
            highResCandidateUrl = payload.sourceUrl;
            els.highResBanner.hidden = false;
          }
        }
      }
    } catch (err) {
      console.warn('Fuse Bead Studio: failed loading pending payload', err);
    }
  }

  if (!loadedPending) {
    await loadImageFromSrc(generateDemoDataUrl(), 'Retro Mushroom Buddy');
  }
});
