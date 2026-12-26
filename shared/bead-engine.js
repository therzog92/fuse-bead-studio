/**
 * Fuse Bead Studio — Core Image-to-Bead Conversion & Rendering Engine
 *
 * Features inspired by popular fuse bead apps:
 *  - Aspect-ratio-aware Auto-Fit across up to N interlocking pegboards
 *  - Human-friendly Quadrant (2x2) & Pair (2x1 / 1x2) splitting metadata
 *  - Corner flood-fill background removal + automatic margin trimming
 *  - Exact area-averaged (box) downsampling for crisp bead edges
 *  - Perceptual CIE94 Lab matching for Perler, Artkal, and Hama palettes
 *  - Floyd-Steinberg & Bayer 4x4 ordered dithering
 *  - Optional max-color simplification & rare-color merge
 *  - High-speed thumbnail renderer + detailed Studio/Export bead renderer
 */
(function (global) {
  'use strict';

  const Palettes = global.FuseBeadPalettes;

  const BAYER_4X4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  function parseLayout(str) {
    if (!str || str === 'auto') return null;
    const m = /^(\d+)x(\d+)$/i.exec(String(str).trim());
    if (!m) return null;
    return {
      cols: Math.max(1, Math.min(8, parseInt(m[1], 10))),
      rows: Math.max(1, Math.min(8, parseInt(m[2], 10))),
    };
  }

  /**
   * Determine the best board grid (cols x rows) for an image.
   */
  function chooseBoardLayout(imgW, imgH, boardW, boardH, maxBoards, forcedLayout) {
    const bw = Math.max(5, Math.min(150, Math.round(boardW || 29)));
    const bh = Math.max(5, Math.min(150, Math.round(boardH || 29)));
    const maxB = Math.max(1, Math.min(16, Math.round(maxBoards || 1)));
    const aspect = Math.max(0.05, imgW / Math.max(1, imgH));

    const forced = parseLayout(forcedLayout);
    if (forced) {
      return { cols: forced.cols, rows: forced.rows, boardW: bw, boardH: bh };
    }

    let best = { cols: 1, rows: 1, area: 0, fill: 0, count: 1 };
    let maxPossibleArea = 0;

    // First pass: evaluate all valid grids <= maxB
    const candidates = [];
    for (let cols = 1; cols <= maxB; cols++) {
      for (let rows = 1; rows <= maxB; rows++) {
        const count = cols * rows;
        if (count > maxB) continue;
        const capW = cols * bw;
        const capH = rows * bh;
        let fitW = capW;
        let fitH = fitW / aspect;
        if (fitH > capH) {
          fitH = capH;
          fitW = fitH * aspect;
        }
        const area = fitW * fitH;
        const fill = area / (capW * capH);
        if (area > maxPossibleArea) maxPossibleArea = area;
        candidates.push({ cols, rows, area, fill, count });
      }
    }

    // Prefer the fewest boards that achieve at least 94% of max area; tie-break by fill ratio
    for (const c of candidates) {
      if (c.area >= maxPossibleArea * 0.94) {
        const scoreBetter =
          best.area === 0 ||
          c.count < best.count ||
          (c.count === best.count && c.fill > best.fill + 0.01) ||
          (c.count === best.count && Math.abs(c.fill - best.fill) <= 0.01 && c.area > best.area);
        if (scoreBetter) best = c;
      }
    }

    return { cols: best.cols, rows: best.rows, boardW: bw, boardH: bh };
  }

  /**
   * Build human-friendly labels for each board tile (Pair, Quadrant, or R/C).
   */
  function buildTiles(cols, rows, boardW, boardH, cells) {
    const tiles = [];
    const total = cols * rows;
    const modeName =
      total === 1
        ? 'single'
        : cols === 2 && rows === 1
        ? 'pair-horizontal'
        : cols === 1 && rows === 2
        ? 'pair-vertical'
        : cols === 2 && rows === 2
        ? 'quadrants'
        : 'grid';

    const quadNames = [
      ['Q1', 'Top-Left', 'quadrant-Q1-top-left'],
      ['Q2', 'Top-Right', 'quadrant-Q2-top-right'],
      ['Q3', 'Bottom-Left', 'quadrant-Q3-bottom-left'],
      ['Q4', 'Bottom-Right', 'quadrant-Q4-bottom-right'],
    ];

    function shortTileCode(c, r) {
      if (modeName === 'single') return 'Board 1';
      if (modeName === 'pair-horizontal') return c === 0 ? 'Pair 1' : 'Pair 2';
      if (modeName === 'pair-vertical') return r === 0 ? 'Pair 1' : 'Pair 2';
      if (modeName === 'quadrants') return quadNames[r * 2 + c][0];
      return `R${r + 1}C${c + 1}`;
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        let code = `R${r + 1}C${c + 1}`;
        let label = `Board R${r + 1}C${c + 1}`;
        let shortLabel = code;
        let slug = `board-r${r + 1}c${c + 1}`;

        if (modeName === 'single') {
          code = 'B1';
          label = 'Single Board';
          shortLabel = 'Single';
          slug = 'single-board';
        } else if (modeName === 'pair-horizontal') {
          code = c === 0 ? 'P1' : 'P2';
          label = c === 0 ? 'Pair 1 (Left)' : 'Pair 2 (Right)';
          shortLabel = c === 0 ? 'Left' : 'Right';
          slug = c === 0 ? 'pair-1-left' : 'pair-2-right';
        } else if (modeName === 'pair-vertical') {
          code = r === 0 ? 'P1' : 'P2';
          label = r === 0 ? 'Pair 1 (Top)' : 'Pair 2 (Bottom)';
          shortLabel = r === 0 ? 'Top' : 'Bottom';
          slug = r === 0 ? 'pair-1-top' : 'pair-2-bottom';
        } else if (modeName === 'quadrants') {
          const q = quadNames[idx];
          code = q[0];
          label = `${q[0]} (${q[1]})`;
          shortLabel = q[0];
          slug = q[2];
        }

        const x0 = c * boardW;
        const y0 = r * boardH;
        const gridW = cols * boardW;
        let beadCount = 0;
        const counts = new Map();

        if (cells) {
          for (let ly = 0; ly < boardH; ly++) {
            for (let lx = 0; lx < boardW; lx++) {
              const cell = cells[(y0 + ly) * gridW + (x0 + lx)];
              if (cell) {
                beadCount++;
                const prev = counts.get(cell.code);
                if (prev) prev.count++;
                else counts.set(cell.code, { color: cell, count: 1 });
              }
            }
          }
        }

        const bom = Array.from(counts.values()).sort((a, b) => b.count - a.count);

        tiles.push({
          index: idx,
          col: c,
          row: r,
          x0,
          y0,
          width: boardW,
          height: boardH,
          code,
          label,
          shortLabel,
          slug,
          modeName,
          beadCount,
          isEmpty: beadCount === 0,
          bom,
          neighbors: {
            left: c > 0 ? shortTileCode(c - 1, r) : null,
            right: c < cols - 1 ? shortTileCode(c + 1, r) : null,
            top: r > 0 ? shortTileCode(c, r - 1) : null,
            bottom: r < rows - 1 ? shortTileCode(c, r + 1) : null,
          },
        });
      }
    }
    return tiles;
  }

  function applyColorAdjust(r, g, b, brightness, contrast, saturation) {
    let nr = r;
    let ng = g;
    let nb = b;

    if (brightness) {
      const shift = (brightness / 100) * 255;
      nr += shift;
      ng += shift;
      nb += shift;
    }

    if (contrast) {
      const c = contrast * 2.55;
      const factor = (259 * (c + 255)) / (255 * (259 - c));
      nr = factor * (nr - 128) + 128;
      ng = factor * (ng - 128) + 128;
      nb = factor * (nb - 128) + 128;
    }

    if (saturation) {
      const sat = 1 + saturation / 100;
      const lum = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
      nr = lum + (nr - lum) * sat;
      ng = lum + (ng - lum) * sat;
      nb = lum + (nb - lum) * sat;
    }

    return [
      Math.max(0, Math.min(255, nr)),
      Math.max(0, Math.min(255, ng)),
      Math.max(0, Math.min(255, nb)),
    ];
  }

  /**
   * Corner flood-fill background removal on RGBA Uint8ClampedArray.
   * Preserves interior whites/colors (like eyes or highlights)!
   */
  function removeBackgroundFloodFill(data, width, height, tolerance) {
    const visited = new Uint8Array(width * height);
    const tolSq = tolerance * tolerance * 3.0;

    // Sample corner seeds that are opaque
    const corners = [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
    ];

    const seeds = [];
    for (const [cx, cy] of corners) {
      const p = (cy * width + cx) * 4;
      if (data[p + 3] > 20) {
        seeds.push([data[p], data[p + 1], data[p + 2]]);
      }
    }

    // Only remove if at least 2 corners look similar (avoids eating photos/scenes)
    if (seeds.length >= 2) {
      const ref = seeds[0];
      let matchingCorners = 0;
      for (const s of seeds) {
        const dr = s[0] - ref[0];
        const dg = s[1] - ref[1];
        const db = s[2] - ref[2];
        if (dr * dr + dg * dg + db * db <= Math.max(tolSq, 40 * 40 * 3)) {
          matchingCorners++;
        }
      }
      if (matchingCorners < 2) return;
    } else if (seeds.length === 0) {
      return;
    }

    const queueX = new Int32Array(width * height);
    const queueY = new Int32Array(width * height);
    let head = 0;
    let tail = 0;

    // Seed edges with pixels close to corner color
    const refColor = seeds[0];
    const [r0, g0, b0] = refColor;

    function maybeEnqueue(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const idx = y * width + x;
      if (visited[idx]) return;
      const p = idx * 4;
      if (data[p + 3] < 20) {
        visited[idx] = 1;
        queueX[tail] = x;
        queueY[tail] = y;
        tail++;
        return;
      }
      const dr = data[p] - r0;
      const dg = data[p + 1] - g0;
      const db = data[p + 2] - b0;
      if (dr * dr + dg * dg + db * db <= tolSq) {
        visited[idx] = 1;
        data[p + 3] = 0;
        queueX[tail] = x;
        queueY[tail] = y;
        tail++;
      }
    }

    for (let x = 0; x < width; x++) {
      maybeEnqueue(x, 0);
      maybeEnqueue(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      maybeEnqueue(0, y);
      maybeEnqueue(width - 1, y);
    }

    while (head < tail) {
      const cx = queueX[head];
      const cy = queueY[head];
      head++;
      maybeEnqueue(cx - 1, cy);
      maybeEnqueue(cx + 1, cy);
      maybeEnqueue(cx, cy - 1);
      maybeEnqueue(cx, cy + 1);
    }
  }

  function findOpaqueBounds(data, width, height) {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 32) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) {
      return { x: 0, y: 0, w: width, h: height };
    }
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  /**
   * Box-average downsample srcImageData region -> target (tw x th) RGBA float array.
   */
  function boxDownsample(srcData, srcW, bounds, tw, th) {
    const out = new Float32Array(tw * th * 4);
    const scaleX = bounds.w / tw;
    const scaleY = bounds.h / th;

    for (let ty = 0; ty < th; ty++) {
      const sy0 = bounds.y + Math.floor(ty * scaleY);
      const sy1 = Math.max(sy0 + 1, Math.min(bounds.y + bounds.h, Math.ceil((ty + 1) * scaleY)));
      for (let tx = 0; tx < tw; tx++) {
        const sx0 = bounds.x + Math.floor(tx * scaleX);
        const sx1 = Math.max(sx0 + 1, Math.min(bounds.x + bounds.w, Math.ceil((tx + 1) * scaleX)));

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumA = 0;
        let opaqueCount = 0;
        let totalCount = 0;

        for (let y = sy0; y < sy1; y++) {
          for (let x = sx0; x < sx1; x++) {
            const p = (y * srcW + x) * 4;
            const a = srcData[p + 3];
            totalCount++;
            if (a > 12) {
              const af = a / 255;
              sumR += srcData[p] * af;
              sumG += srcData[p + 1] * af;
              sumB += srcData[p + 2] * af;
              sumA += af;
              opaqueCount++;
            }
          }
        }

        const outP = (ty * tw + tx) * 4;
        if (sumA > 0 && opaqueCount / totalCount >= 0.28) {
          out[outP] = sumR / sumA;
          out[outP + 1] = sumG / sumA;
          out[outP + 2] = sumB / sumA;
          out[outP + 3] = 255;
        } else {
          out[outP + 3] = 0;
        }
      }
    }
    return out;
  }

  /**
   * Build a quick quantized color palette for Full Color mode (median-box bucketing).
   */
  function buildDynamicColorEntry(r, g, b, cache) {
    const qr = Math.max(0, Math.min(255, Math.round(r / 8) * 8));
    const qg = Math.max(0, Math.min(255, Math.round(g / 8) * 8));
    const qb = Math.max(0, Math.min(255, Math.round(b / 8) * 8));
    const hex = Palettes.rgbToHex(qr, qg, qb).toUpperCase();
    let entry = cache.get(hex);
    if (!entry) {
      const [l, a, bb] = Palettes.rgbToLab(qr, qg, qb);
      entry = {
        index: cache.size,
        code: hex.slice(1),
        name: hex,
        hex,
        r: qr,
        g: qg,
        b: qb,
        l,
        a,
        bLab: bb,
        isDark: Palettes.luminance(qr, qg, qb) < 128,
      };
      cache.set(hex, entry);
    }
    return entry;
  }

  /**
   * Convert an image element/canvas/bitmap into a Fuse Bead Pattern object.
   */
  function convertImageToBeadPattern(source, options = {}) {
    const srcRawW = source.naturalWidth || source.videoWidth || source.width;
    const srcRawH = source.naturalHeight || source.videoHeight || source.height;
    if (!srcRawW || !srcRawH) {
      throw new Error('Image has zero dimensions');
    }

    // Step 1: Draw source to bounded analysis canvas (fast & uniform for bg removal)
    const maxAnalysis = 320;
    const scale = Math.min(1, maxAnalysis / Math.max(srcRawW, srcRawH));
    const aw = Math.max(1, Math.round(srcRawW * scale));
    const ah = Math.max(1, Math.round(srcRawH * scale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = aw;
    workCanvas.height = ah;
    const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
    wctx.imageSmoothingEnabled = true;
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(source, 0, 0, aw, ah);

    const imgData = wctx.getImageData(0, 0, aw, ah);
    const data = imgData.data;

    if (options.bgRemove) {
      removeBackgroundFloodFill(data, aw, ah, options.bgTolerance ?? 28);
    }

    const bounds = options.trimMargin
      ? findOpaqueBounds(data, aw, ah)
      : { x: 0, y: 0, w: aw, h: ah };

    // Step 2: Decide board grid layout (auto-fit or fixed CxR)
    const layout = chooseBoardLayout(
      bounds.w,
      bounds.h,
      options.boardWidth ?? 29,
      options.boardHeight ?? 29,
      options.maxBoards ?? 1,
      options.boardLayout || 'auto'
    );

    const gridW = layout.cols * layout.boardW;
    const gridH = layout.rows * layout.boardH;

    // Fit artwork inside gridW x gridH preserving aspect ratio
    const artAspect = bounds.w / Math.max(1, bounds.h);
    let targetW = gridW;
    let targetH = Math.round(targetW / artAspect);
    if (targetH > gridH) {
      targetH = gridH;
      targetW = Math.round(targetH * artAspect);
    }
    targetW = Math.max(1, Math.min(gridW, targetW));
    targetH = Math.max(1, Math.min(gridH, targetH));

    const offsetX = Math.floor((gridW - targetW) / 2);
    const offsetY = Math.floor((gridH - targetH) / 2);

    // Step 3: Box-average downsample to targetW x targetH
    const sampled = boxDownsample(data, aw, bounds, targetW, targetH);

    // Apply brightness / contrast / saturation tweaks
    const bri = options.brightness ?? 0;
    const con = options.contrast ?? 0;
    const sat = options.saturation ?? 0;
    if (bri || con || sat) {
      for (let i = 0; i < targetW * targetH; i++) {
        const p = i * 4;
        if (sampled[p + 3] > 0) {
          const [nr, ng, nb] = applyColorAdjust(sampled[p], sampled[p + 1], sampled[p + 2], bri, con, sat);
          sampled[p] = nr;
          sampled[p + 1] = ng;
          sampled[p + 2] = nb;
        }
      }
    }

    // Step 4: Match colors to palette with optional dithering
    const palette = Palettes.PALETTES[options.paletteId] || Palettes.PALETTES.perler;
    const useFullColor = !palette.colors || palette.colors.length === 0;
    const dither = options.dither || 'none';
    const dynamicCache = new Map();

    const cells = new Array(gridW * gridH).fill(null);

    function matchPixel(r, g, b) {
      if (useFullColor) {
        return buildDynamicColorEntry(r, g, b, dynamicCache);
      }
      return Palettes.findNearestColor(r, g, b, palette.colors);
    }

    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        const p = (y * targetW + x) * 4;
        if (sampled[p + 3] <= 0) continue;

        let r = sampled[p];
        let g = sampled[p + 1];
        let b = sampled[p + 2];

        if (dither === 'bayer' && !useFullColor) {
          const threshold = (BAYER_4X4[y & 3][x & 3] / 16 - 0.5) * 32;
          r = Math.max(0, Math.min(255, r + threshold));
          g = Math.max(0, Math.min(255, g + threshold));
          b = Math.max(0, Math.min(255, b + threshold));
        }

        const matched = matchPixel(r, g, b);
        const gx = offsetX + x;
        const gy = offsetY + y;
        cells[gy * gridW + gx] = matched;

        if (dither === 'floyd' && !useFullColor) {
          const er = r - matched.r;
          const eg = g - matched.g;
          const eb = b - matched.b;
          const spread = (dx, dy, w) => {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= targetW || ny < 0 || ny >= targetH) return;
            const np = (ny * targetW + nx) * 4;
            if (sampled[np + 3] <= 0) return;
            sampled[np] = Math.max(0, Math.min(255, sampled[np] + er * w));
            sampled[np + 1] = Math.max(0, Math.min(255, sampled[np + 1] + eg * w));
            sampled[np + 2] = Math.max(0, Math.min(255, sampled[np + 2] + eb * w));
          };
          spread(1, 0, 7 / 16);
          spread(-1, 1, 3 / 16);
          spread(0, 1, 5 / 16);
          spread(1, 1, 1 / 16);
        }
      }
    }

    // Step 5: Optional Max Colors simplification (keeps top N frequent colors)
    const maxColors = Math.max(0, Math.round(options.maxColors || 0));
    if (maxColors > 0) {
      simplifyColorsInPlace(cells, maxColors);
    }

    // Step 6: Compute BOM and board tiles
    const bom = computeBom(cells);
    const tiles = buildTiles(layout.cols, layout.rows, layout.boardW, layout.boardH, cells);
    const totalBeads = bom.reduce((sum, item) => sum + item.count, 0);

    return {
      gridW,
      gridH,
      artW: targetW,
      artH: targetH,
      offsetX,
      offsetY,
      cols: layout.cols,
      rows: layout.rows,
      boardW: layout.boardW,
      boardH: layout.boardH,
      boardCount: layout.cols * layout.rows,
      paletteId: palette.id,
      paletteName: palette.name,
      cells,
      bom,
      tiles,
      totalBeads,
      colorCount: bom.length,
      layoutSummary: tiles[0]
        ? tiles[0].modeName === 'quadrants'
          ? '2×2 Quadrants'
          : tiles[0].modeName === 'pair-horizontal'
          ? '2×1 Pair (L/R)'
          : tiles[0].modeName === 'pair-vertical'
          ? '1×2 Pair (T/B)'
          : tiles[0].modeName === 'single'
          ? '1 Board'
          : `${layout.cols}×${layout.rows} Boards`
        : `${layout.cols}×${layout.rows}`,
    };
  }

  function simplifyColorsInPlace(cells, maxColors) {
    const freq = new Map();
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!c) continue;
      const prev = freq.get(c.code);
      if (prev) prev.count++;
      else freq.set(c.code, { color: c, count: 1 });
    }
    if (freq.size <= maxColors) return;
    const sorted = Array.from(freq.values()).sort((a, b) => b.count - a.count);
    const kept = sorted.slice(0, maxColors).map((x) => x.color);
    const keptSet = new Set(kept.map((c) => c.code));
    const remap = new Map();
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!c || keptSet.has(c.code)) continue;
      let target = remap.get(c.code);
      if (!target) {
        target = Palettes.findNearestColor(c.r, c.g, c.b, kept);
        remap.set(c.code, target);
      }
      cells[i] = target;
    }
  }

  function computeBom(cells) {
    const map = new Map();
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!c) continue;
      const prev = map.get(c.code);
      if (prev) prev.count++;
      else map.set(c.code, { color: c, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }

  /**
   * Recompute BOM and tile metadata after interactive painting/erasing in Studio.
   */
  function refreshPatternStats(pattern) {
    pattern.bom = computeBom(pattern.cells);
    pattern.tiles = buildTiles(pattern.cols, pattern.rows, pattern.boardW, pattern.boardH, pattern.cells);
    pattern.totalBeads = pattern.bom.reduce((s, item) => s + item.count, 0);
    pattern.colorCount = pattern.bom.length;
    return pattern;
  }

  /**
   * Render either the whole pattern or a rectangular region (e.g. single tile) to a canvas.
   */
  function renderRegionToCanvas(pattern, canvas, region, opts = {}) {
    const rx = region ? region.x0 : 0;
    const ry = region ? region.y0 : 0;
    const rw = region ? region.width : pattern.gridW;
    const rh = region ? region.height : pattern.gridH;

    const cellSize = Math.max(2, opts.cellSize || 16);
    const pad = opts.padding || 0;
    const width = rw * cellSize + pad * 2;
    const height = rh * cellSize + pad * 2;

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext('2d');
    const style = opts.beadStyle || 'round';
    const bgColor = opts.background || '#141722';
    const highlightCode = opts.highlightCode || null;
    const showGrid = opts.showGrid ?? cellSize >= 10;
    const showCodes = opts.showCodes && cellSize >= 18;
    const showBoardLines = opts.showBoardLines ?? !region;
    const lightweight = !!opts.lightweight;

    // Background fill
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    // Optional checkerboard/peg dots for empty board holes
    const pegColor = opts.pegColor || (bgColor === '#FFFFFF' || bgColor === '#ffffff' ? '#E2E5EC' : 'rgba(255,255,255,0.09)');
    if (cellSize >= 5 && !lightweight) {
      ctx.fillStyle = pegColor;
      const pegR = Math.max(0.8, cellSize * 0.08);
      for (let ly = 0; ly < rh; ly++) {
        const cy = pad + (ly + 0.5) * cellSize;
        for (let lx = 0; lx < rw; lx++) {
          const cell = pattern.cells[(ry + ly) * pattern.gridW + (rx + lx)];
          if (!cell) {
            const cx = pad + (lx + 0.5) * cellSize;
            ctx.beginPath();
            ctx.arc(cx, cy, pegR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Draw beads
    const outerR = cellSize * 0.455;
    const holeR = cellSize * 0.165;
    const isLightBg = bgColor.toLowerCase() === '#ffffff' || bgColor.toLowerCase() === '#f8fafc';
    const holeFill = isLightBg ? '#FFFFFF' : bgColor;

    if (showCodes) {
      ctx.font = `700 ${Math.max(7, Math.floor(cellSize * 0.28))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }

    for (let ly = 0; ly < rh; ly++) {
      const py = pad + ly * cellSize;
      const cy = py + cellSize * 0.5;
      const rowOffset = (ry + ly) * pattern.gridW;

      for (let lx = 0; lx < rw; lx++) {
        const cell = pattern.cells[rowOffset + rx + lx];
        if (!cell) continue;

        const px = pad + lx * cellSize;
        const cx = px + cellSize * 0.5;
        const dimmed = highlightCode && cell.code !== highlightCode;

        ctx.globalAlpha = dimmed ? 0.16 : 1;

        if (style === 'square') {
          ctx.fillStyle = cell.hex;
          const gap = cellSize >= 8 ? 0.5 : 0;
          ctx.fillRect(px + gap, py + gap, cellSize - gap * 2, cellSize - gap * 2);
        } else if (style === 'flat' || cellSize < 6) {
          ctx.fillStyle = cell.hex;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(1, outerR), 0, Math.PI * 2);
          ctx.fill();
          if (cellSize >= 5 && style !== 'flat') {
            ctx.fillStyle = holeFill;
            ctx.beginPath();
            ctx.arc(cx, cy, Math.max(0.7, holeR), 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Classic hollow fuse bead with subtle plastic highlight bevel
          ctx.fillStyle = cell.hex;
          ctx.beginPath();
          ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
          ctx.fill();

          if (!lightweight && cellSize >= 9) {
            // Subtle top-left rim highlight
            ctx.strokeStyle = 'rgba(255,255,255,0.28)';
            ctx.lineWidth = Math.max(1, cellSize * 0.06);
            ctx.beginPath();
            ctx.arc(cx, cy, outerR - ctx.lineWidth * 0.6, Math.PI * 0.9, Math.PI * 1.8);
            ctx.stroke();

            // Subtle bottom-right rim shade
            ctx.strokeStyle = 'rgba(0,0,0,0.22)';
            ctx.beginPath();
            ctx.arc(cx, cy, outerR - ctx.lineWidth * 0.6, Math.PI * 0.05, Math.PI * 0.8);
            ctx.stroke();
          }

          if (!showCodes) {
            ctx.fillStyle = holeFill;
            ctx.beginPath();
            ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        if (showCodes) {
          ctx.fillStyle = cell.isDark ? '#FFFFFF' : '#111827';
          const shortCode = cell.code.length > 4 ? cell.code.slice(0, 4) : cell.code;
          ctx.fillText(shortCode, cx, cy + 0.5);
        }
      }
    }
    ctx.globalAlpha = 1;

    // Fine grid lines
    if (showGrid && cellSize >= 8) {
      ctx.strokeStyle = isLightBg ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= rw; x++) {
        const gx = Math.round(pad + x * cellSize) + 0.5;
        ctx.moveTo(gx, pad);
        ctx.lineTo(gx, pad + rh * cellSize);
      }
      for (let y = 0; y <= rh; y++) {
        const gy = Math.round(pad + y * cellSize) + 0.5;
        ctx.moveTo(pad, gy);
        ctx.lineTo(pad + rw * cellSize, gy);
      }
      ctx.stroke();

      // Subtle 5-bead guide lines (super helpful when counting on pegboards!)
      if (cellSize >= 12) {
        ctx.strokeStyle = isLightBg ? 'rgba(15,23,42,0.26)' : 'rgba(255,255,255,0.2)';
        ctx.beginPath();
        for (let x = 5; x < rw; x += 5) {
          if (!region && x % pattern.boardW === 0) continue;
          const gx = Math.round(pad + x * cellSize) + 0.5;
          ctx.moveTo(gx, pad);
          ctx.lineTo(gx, pad + rh * cellSize);
        }
        for (let y = 5; y < rh; y += 5) {
          if (!region && y % pattern.boardH === 0) continue;
          const gy = Math.round(pad + y * cellSize) + 0.5;
          ctx.moveTo(pad, gy);
          ctx.lineTo(pad + rw * cellSize, gy);
        }
        ctx.stroke();
      }
    }

    // Board split lines & quadrant/pair badges on overview
    if (showBoardLines && (pattern.cols > 1 || pattern.rows > 1)) {
      ctx.save();
      ctx.strokeStyle = opts.boardLineColor || '#38BDF8';
      ctx.lineWidth = Math.max(2, Math.min(4, cellSize * 0.14));
      ctx.setLineDash([Math.max(4, cellSize * 0.4), Math.max(3, cellSize * 0.25)]);
      ctx.beginPath();
      for (let c = 1; c < pattern.cols; c++) {
        const gx = Math.round(pad + c * pattern.boardW * cellSize);
        ctx.moveTo(gx, pad);
        ctx.lineTo(gx, pad + rh * cellSize);
      }
      for (let r = 1; r < pattern.rows; r++) {
        const gy = Math.round(pad + r * pattern.boardH * cellSize);
        ctx.moveTo(pad, gy);
        ctx.lineTo(pad + rw * cellSize, gy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (opts.showTileBadges && cellSize >= 4) {
        const fontSize = Math.max(10, Math.min(18, Math.round(pattern.boardW * cellSize * 0.08)));
        ctx.font = `800 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        for (const tile of pattern.tiles) {
          const tx = pad + tile.x0 * cellSize + 6;
          const ty = pad + tile.y0 * cellSize + 6;
          const label = tile.shortLabel;
          const tw = ctx.measureText(label).width + 10;
          const th = fontSize + 6;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(tx, ty, tw, th, 5);
          else ctx.rect(tx, ty, tw, th);
          ctx.fill();
          ctx.fillStyle = '#38BDF8';
          ctx.fillText(label, tx + 5, ty + 3);
        }
      }
      ctx.restore();
    }

    return canvas;
  }

  function renderPatternToCanvas(pattern, canvas, opts = {}) {
    return renderRegionToCanvas(pattern, canvas, null, opts);
  }

  function renderTileToCanvas(pattern, tile, canvas, opts = {}) {
    return renderRegionToCanvas(pattern, canvas, tile, opts);
  }

  global.FuseBeadEngine = {
    parseLayout,
    chooseBoardLayout,
    buildTiles,
    convertImageToBeadPattern,
    refreshPatternStats,
    computeBom,
    renderRegionToCanvas,
    renderPatternToCanvas,
    renderTileToCanvas,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
