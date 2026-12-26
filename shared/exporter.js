/**
 * Fuse Bead Studio — Pattern, Quadrant/Pair Tile, ZIP, CSV & Printable Sheet Exporter
 */
(function (global) {
  'use strict';

  const Engine = global.FuseBeadEngine;
  const Zip = global.FuseBeadZip;

  function sanitizeFilename(name) {
    return (name || 'fuse-bead-pattern')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'fuse-bead-pattern';
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode canvas to PNG'));
      }, 'image/png');
    });
  }

  async function canvasToUint8Array(canvas) {
    const blob = await canvasToBlob(canvas);
    return new Uint8Array(await blob.arrayBuffer());
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /**
   * Draw a complete high-resolution labeled sheet for a single board tile
   * (with header, mini-map, 1..N rulers, stitch edge arrows, and per-tile BOM).
   */
  function buildTileSheetCanvas(pattern, tile, opts = {}) {
    const cellSize = opts.cellSize || Math.max(18, Math.min(34, Math.floor(860 / Math.max(tile.width, tile.height))));
    const showCodes = opts.showCodes ?? true;
    const beadStyle = opts.beadStyle || 'round';
    const lightPrint = opts.lightPrint ?? true;

    const bg = lightPrint ? '#FFFFFF' : '#111827';
    const fg = lightPrint ? '#0F172A' : '#F8FAFC';
    const muted = lightPrint ? '#475569' : '#94A3B8';
    const border = lightPrint ? '#CBD5E1' : '#334155';
    const accent = lightPrint ? '#0284C7' : '#38BDF8';

    const ruler = 34;
    const stitchMargin = 28;
    const headerH = 92;
    const gridPxW = tile.width * cellSize;
    const gridPxH = tile.height * cellSize;

    // BOM layout calculations
    const bomCols = Math.max(1, Math.min(4, Math.floor((gridPxW + ruler * 2) / 170)));
    const bomRows = Math.ceil(tile.bom.length / bomCols);
    const bomRowH = 24;
    const bomH = tile.bom.length > 0 ? 42 + bomRows * bomRowH + 16 : 24;

    const sidePad = 36;
    const canvasW = Math.max(620, sidePad * 2 + stitchMargin * 2 + ruler * 2 + gridPxW);
    const gridOriginX = Math.floor((canvasW - gridPxW) / 2);
    const gridOriginY = headerH + stitchMargin + ruler;
    const canvasH = gridOriginY + gridPxH + ruler + stitchMargin + bomH;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Header
    ctx.fillStyle = fg;
    ctx.font = '800 24px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const titlePrefix = opts.title ? `${opts.title} — ` : '';
    ctx.fillText(`${titlePrefix}${tile.label}`, sidePad, 22);

    ctx.fillStyle = muted;
    ctx.font = '500 13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(
      `${tile.width}×${tile.height} pegboard  ·  ${pattern.paletteName}  ·  ${tile.beadCount} beads  ·  ${tile.bom.length} colors`,
      sidePad,
      54
    );

    // Mini-map on the top right showing position inside multi-board grid
    if (pattern.cols > 1 || pattern.rows > 1) {
      const mmMax = 56;
      const cellMM = Math.min(mmMax / pattern.cols, mmMax / pattern.rows);
      const mmW = pattern.cols * cellMM;
      const mmH = pattern.rows * cellMM;
      const mmX = canvasW - sidePad - mmW;
      const mmY = 18;
      for (let r = 0; r < pattern.rows; r++) {
        for (let c = 0; c < pattern.cols; c++) {
          const isHere = r === tile.row && c === tile.col;
          ctx.fillStyle = isHere ? accent : lightPrint ? '#E2E8F0' : '#1E293B';
          ctx.fillRect(mmX + c * cellMM + 1, mmY + r * cellMM + 1, cellMM - 2, cellMM - 2);
          ctx.strokeStyle = isHere ? accent : border;
          ctx.lineWidth = 1;
          ctx.strokeRect(mmX + c * cellMM + 1, mmY + r * cellMM + 1, cellMM - 2, cellMM - 2);
        }
      }
      ctx.fillStyle = muted;
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Board ${tile.index + 1}/${pattern.boardCount}`, mmX + mmW / 2, mmY + mmH + 5);
    }

    // Header divider
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sidePad, headerH - 6);
    ctx.lineTo(canvasW - sidePad, headerH - 6);
    ctx.stroke();

    // Render bead grid for this tile
    const tileCanvas = document.createElement('canvas');
    Engine.renderTileToCanvas(pattern, tile, tileCanvas, {
      cellSize,
      beadStyle,
      background: lightPrint ? '#FFFFFF' : '#0F172A',
      showGrid: true,
      showCodes,
      showBoardLines: false,
      padding: 0,
    });
    ctx.drawImage(tileCanvas, gridOriginX, gridOriginY);

    // Outer frame around board
    ctx.strokeStyle = fg;
    ctx.lineWidth = 2;
    ctx.strokeRect(gridOriginX - 0.5, gridOriginY - 0.5, gridPxW + 1, gridPxH + 1);

    // Coordinate rulers (1..width, 1..height)
    ctx.fillStyle = muted;
    const step = cellSize < 14 ? 5 : cellSize < 22 ? 2 : 1;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let lx = 0; lx < tile.width; lx++) {
      const n = lx + 1;
      if (n === 1 || n === tile.width || n % step === 0) {
        const cx = gridOriginX + (lx + 0.5) * cellSize;
        ctx.fillText(String(n), cx, gridOriginY - 12);
        ctx.fillText(String(n), cx, gridOriginY + gridPxH + 13);
      }
    }
    for (let ly = 0; ly < tile.height; ly++) {
      const n = ly + 1;
      if (n === 1 || n === tile.height || n % step === 0) {
        const cy = gridOriginY + (ly + 0.5) * cellSize;
        ctx.textAlign = 'right';
        ctx.fillText(String(n), gridOriginX - 8, cy);
        ctx.textAlign = 'left';
        ctx.fillText(String(n), gridOriginX + gridPxW + 8, cy);
      }
    }

    // Neighbor stitch indicators
    ctx.fillStyle = accent;
    ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (tile.neighbors.top) {
      ctx.fillText(`↑ Stitch top edge to ${tile.neighbors.top}`, gridOriginX + gridPxW / 2, gridOriginY - ruler - 12);
    }
    if (tile.neighbors.bottom) {
      ctx.fillText(`↓ Stitch bottom edge to ${tile.neighbors.bottom}`, gridOriginX + gridPxW / 2, gridOriginY + gridPxH + ruler + 13);
    }
    if (tile.neighbors.left) {
      ctx.save();
      ctx.translate(gridOriginX - ruler - 14, gridOriginY + gridPxH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(`↑ Left edge joins ${tile.neighbors.left}`, 0, 0);
      ctx.restore();
    }
    if (tile.neighbors.right) {
      ctx.save();
      ctx.translate(gridOriginX + gridPxW + ruler + 14, gridOriginY + gridPxH / 2);
      ctx.rotate(Math.PI / 2);
      ctx.fillText(`↑ Right edge joins ${tile.neighbors.right}`, 0, 0);
      ctx.restore();
    }

    // Per-tile Bead Count / Legend
    const bomTop = gridOriginY + gridPxH + ruler + stitchMargin + 8;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sidePad, bomTop);
    ctx.lineTo(canvasW - sidePad, bomTop);
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      tile.bom.length > 0 ? `Beads Needed for ${tile.shortLabel}` : 'This board is blank (0 beads)',
      sidePad,
      bomTop + 10
    );

    const colW = (canvasW - sidePad * 2) / bomCols;
    tile.bom.forEach((entry, i) => {
      const col = i % bomCols;
      const row = Math.floor(i / bomCols);
      const bx = sidePad + col * colW;
      const by = bomTop + 36 + row * bomRowH;

      ctx.fillStyle = entry.color.hex;
      ctx.fillRect(bx, by + 2, 15, 15);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 2.5, 14, 14);

      ctx.fillStyle = fg;
      ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(entry.color.code, bx + 22, by + 3);

      ctx.fillStyle = muted;
      ctx.font = '500 11px ui-sans-serif, system-ui, sans-serif';
      const label = `${entry.color.name} (${entry.count})`;
      ctx.fillText(label.length > 20 ? label.slice(0, 19) + '…' : label, bx + 54, by + 3);
    });

    return canvas;
  }

  /**
   * Draw complete stitched overview PNG with board split lines + total BOM.
   */
  function buildOverviewSheetCanvas(pattern, opts = {}) {
    const maxGridPx = 1200;
    const cellSize = opts.cellSize || Math.max(8, Math.min(26, Math.floor(maxGridPx / Math.max(pattern.gridW, pattern.gridH))));
    const beadStyle = opts.beadStyle || 'round';
    const lightPrint = opts.lightPrint ?? true;
    const showCodes = opts.showCodes && cellSize >= 18;

    const bg = lightPrint ? '#FFFFFF' : '#111827';
    const fg = lightPrint ? '#0F172A' : '#F8FAFC';
    const muted = lightPrint ? '#475569' : '#94A3B8';
    const border = lightPrint ? '#CBD5E1' : '#334155';

    const gridCanvas = document.createElement('canvas');
    Engine.renderPatternToCanvas(pattern, gridCanvas, {
      cellSize,
      beadStyle,
      background: lightPrint ? '#FFFFFF' : '#0F172A',
      showGrid: true,
      showCodes,
      showBoardLines: pattern.boardCount > 1,
      showTileBadges: pattern.boardCount > 1,
      padding: 0,
    });

    const sidePad = 36;
    const headerH = 84;
    const bomCols = Math.max(1, Math.min(5, Math.floor(Math.max(720, gridCanvas.width) / 185)));
    const bomRows = Math.ceil(pattern.bom.length / bomCols);
    const bomRowH = 24;
    const bomH = 52 + bomRows * bomRowH + 20;

    const canvasW = Math.max(760, gridCanvas.width + sidePad * 2);
    const canvasH = headerH + gridCanvas.height + 24 + bomH;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvasW, canvasH);

    ctx.fillStyle = fg;
    ctx.font = '800 26px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(opts.title || 'Fuse Bead Pattern Overview', sidePad, 20);

    ctx.fillStyle = muted;
    ctx.font = '500 13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(
      `${pattern.gridW}×${pattern.gridH} beads  ·  ${pattern.layoutSummary} (${pattern.boardW}×${pattern.boardH} each)  ·  ${pattern.paletteName}  ·  ${pattern.totalBeads} total beads`,
      sidePad,
      54
    );

    const gx = Math.floor((canvasW - gridCanvas.width) / 2);
    ctx.drawImage(gridCanvas, gx, headerH);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 2;
    ctx.strokeRect(gx - 0.5, headerH - 0.5, gridCanvas.width + 1, gridCanvas.height + 1);

    // BOM footer
    const bomTop = headerH + gridCanvas.height + 22;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sidePad, bomTop);
    ctx.lineTo(canvasW - sidePad, bomTop);
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.font = '700 14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(`Shopping List (${pattern.colorCount} colors · ${pattern.totalBeads} beads)`, sidePad, bomTop + 12);

    const colW = (canvasW - sidePad * 2) / bomCols;
    pattern.bom.forEach((entry, i) => {
      const col = i % bomCols;
      const row = Math.floor(i / bomCols);
      const bx = sidePad + col * colW;
      const by = bomTop + 42 + row * bomRowH;

      ctx.fillStyle = entry.color.hex;
      ctx.fillRect(bx, by + 2, 15, 15);
      ctx.strokeStyle = border;
      ctx.strokeRect(bx + 0.5, by + 2.5, 14, 14);

      ctx.fillStyle = fg;
      ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(entry.color.code, bx + 22, by + 3);

      ctx.fillStyle = muted;
      ctx.font = '500 11px ui-sans-serif, system-ui, sans-serif';
      const label = `${entry.color.name} (${entry.count})`;
      ctx.fillText(label.length > 22 ? label.slice(0, 21) + '…' : label, bx + 54, by + 3);
    });

    return canvas;
  }

  function buildBomCsv(pattern) {
    const header = ['Code', 'Name', 'Hex', 'Total', ...pattern.tiles.map((t) => t.shortLabel)];
    const tileMaps = pattern.tiles.map((t) => {
      const m = new Map();
      t.bom.forEach((item) => m.set(item.color.code, item.count));
      return m;
    });
    const rows = [header.join(',')];
    for (const entry of pattern.bom) {
      const row = [
        entry.color.code,
        `"${entry.color.name.replace(/"/g, '""')}"`,
        entry.color.hex,
        entry.count,
        ...tileMaps.map((m) => m.get(entry.color.code) || 0),
      ];
      rows.push(row.join(','));
    }
    return rows.join('\n');
  }

  async function downloadOverviewPng(pattern, opts = {}) {
    const base = sanitizeFilename(opts.title);
    const canvas = buildOverviewSheetCanvas(pattern, opts);
    const blob = await canvasToBlob(canvas);
    triggerDownload(blob, `${base}-overview-${pattern.gridW}x${pattern.gridH}.png`);
  }

  async function downloadTilePng(pattern, tile, opts = {}) {
    const base = sanitizeFilename(opts.title);
    const canvas = buildTileSheetCanvas(pattern, tile, opts);
    const blob = await canvasToBlob(canvas);
    triggerDownload(blob, `${base}-${tile.slug}.png`);
  }

  async function downloadAllTilesAsZip(pattern, opts = {}) {
    const base = sanitizeFilename(opts.title);
    const files = [];

    const overviewCanvas = buildOverviewSheetCanvas(pattern, opts);
    files.push({
      name: `${base}/00-overview.png`,
      data: await canvasToUint8Array(overviewCanvas),
    });

    const skipBlank = opts.skipBlankBoards ?? false;
    for (const tile of pattern.tiles) {
      if (skipBlank && tile.isEmpty && pattern.boardCount > 1) continue;
      const tc = buildTileSheetCanvas(pattern, tile, opts);
      files.push({
        name: `${base}/boards/${String(tile.index + 1).padStart(2, '0')}-${tile.slug}.png`,
        data: await canvasToUint8Array(tc),
      });
    }

    files.push({
      name: `${base}/bead-shopping-list.csv`,
      data: buildBomCsv(pattern),
    });

    const summary = {
      title: opts.title || 'Fuse Bead Pattern',
      palette: pattern.paletteName,
      boardSize: `${pattern.boardW}x${pattern.boardH}`,
      layout: `${pattern.cols}x${pattern.rows} (${pattern.layoutSummary})`,
      totalBeads: pattern.totalBeads,
      colorCount: pattern.colorCount,
      boards: pattern.tiles.map((t) => ({
        label: t.label,
        slug: t.slug,
        beadCount: t.beadCount,
        neighbors: t.neighbors,
      })),
      bom: pattern.bom.map((b) => ({
        code: b.color.code,
        name: b.color.name,
        hex: b.color.hex,
        count: b.count,
      })),
    };
    files.push({
      name: `${base}/pattern-info.json`,
      data: JSON.stringify(summary, null, 2),
    });

    const zipBlob = Zip.createZipBlob(files);
    triggerDownload(zipBlob, `${base}-${pattern.cols}x${pattern.rows}-boards.zip`);
  }

  /**
   * Open a clean, printable multi-page sheet (Overview + 1 page per Quadrant/Pair/Board).
   */
  async function openPrintableSheet(pattern, opts = {}) {
    const overviewUrl = buildOverviewSheetCanvas(pattern, { ...opts, lightPrint: true }).toDataURL('image/png');
    const tileUrls = [];
    for (const tile of pattern.tiles) {
      if (opts.skipBlankBoards && tile.isEmpty && pattern.boardCount > 1) continue;
      const url = buildTileSheetCanvas(pattern, tile, { ...opts, lightPrint: true }).toDataURL('image/png');
      tileUrls.push({ label: tile.label, url });
    }

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${(opts.title || 'Fuse Bead Pattern').replace(/</g, '&lt;')} — Print Sheet</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #f1f5f9; color: #0f172a; }
  .toolbar { position: sticky; top: 0; background: #0f172a; color: #f8fafc; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; }
  .toolbar button { background: #38bdf8; color: #0f172a; border: 0; border-radius: 8px; padding: 8px 16px; font-weight: 700; cursor: pointer; }
  .page { background: #fff; margin: 18px auto; max-width: 960px; padding: 16px; box-shadow: 0 4px 16px rgba(15,23,42,.1); page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  .page img { width: 100%; height: auto; display: block; }
  @media print {
    body { background: #fff; }
    .toolbar { display: none; }
    .page { margin: 0; padding: 0; box-shadow: none; max-width: none; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div><strong>Fuse Bead Studio</strong> · ${tileUrls.length + 1} printable pages (Overview + ${tileUrls.length} board${tileUrls.length === 1 ? '' : 's'})</div>
    <button id="printBtn" type="button">Print / Save as PDF</button>
  </div>
  <div class="page"><img src="${overviewUrl}" alt="Pattern Overview"></div>
  ${tileUrls.map((t) => `<div class="page"><img src="${t.url}" alt="${t.label.replace(/"/g, '&quot;')}"></div>`).join('\n  ')}
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const printWin = window.open(url, '_blank');
    if (printWin) {
      printWin.addEventListener('load', () => {
        const btn = printWin.document.getElementById('printBtn');
        if (btn) {
          btn.addEventListener('click', () => printWin.print());
        }
      });
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function downloadBomCsv(pattern, opts = {}) {
    const base = sanitizeFilename(opts.title);
    const blob = new Blob([buildBomCsv(pattern)], { type: 'text/csv;charset=utf-8' });
    triggerDownload(blob, `${base}-shopping-list.csv`);
  }

  global.FuseBeadExporter = {
    sanitizeFilename,
    buildTileSheetCanvas,
    buildOverviewSheetCanvas,
    buildBomCsv,
    downloadOverviewPng,
    downloadTilePng,
    downloadAllTilesAsZip,
    downloadBomCsv,
    openPrintableSheet,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
