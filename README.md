# Fuse Bead Studio

A Manifest V3 **Chrome Extension** (plus standalone static **Web App** compatible with Synology NAS Web Station) that puts a live fuse bead render **right beside every Google Images search result**.

## Screenshots

### Pattern Studio Editor (Overview & Colors Used / BOM)
![Fuse Bead Studio Pattern Editor with Retro Mushroom Buddy demo](screenshots/studio-editor.png)

### Split Boards / Quadrants & Pairs Output
![Fuse Bead Studio Boards and Splits tab showing 2x2 quadrants](screenshots/studio-splits.png)

### Side-by-Side Google Images Renders
![Side-by-side fuse bead renders next to Google Images results](screenshots/side-by-side.jpg)

### Floating Control Bar & Multi-Board Stitching (`52×52` · `Mini 221`)
![Floating toolbar with custom 52x52 board, Mini 221 palette, and per-image badges](screenshots/floating-toolbar.jpg)

## Features

- **Side-by-Side Google Images Renders**
  - Works on Google Images (`google.com/search?udm=2` and classic `tbm=isch`).
  - Switch between **Side-by-Side (Split)**, **Wide Pair**, and **Beads Only** views.
  - Hover any bead render for a magnified live preview with grid lines and board splits.
  - Compact floating control bar right on Google Images to tweak settings live without leaving the search page.
- **Target Pegboard Size & Multi-Board Stitching**
  - Pegboard presets: `14×14`, `20×20`, `28×28` (Artkal Mini), `29×29` (Perler / Hama Standard), `50×50`, `57×57`, or custom `W×H`.
  - **Max Boards** setting (`1` to `12`) with **Auto-Fit** aspect-ratio math: wide images automatically pick **2×1 Pairs (Left/Right)**, tall images pick **1×2 Pairs (Top/Bottom)**, square images pick **2×2 Quadrants (Q1–Q4)**, etc.
  - Lock any specific grid manually (`1×1`, `2×1`, `1×2`, `2×2`, `3×2`, `2×3`, `3×3`, `4×3`).
- **Authentic Fuse Bead Conversion Engine**
  - Real brand palettes with codes & names: **Perler (Classic 5mm)**, **Artkal S**, **Hama Midi (5mm)**, and **Full Color**.
  - Perceptual **CIE94 Lab** color matching for much better skin tones, reds, and blues than naive RGB distance.
  - **Solid**, **Floyd-Steinberg**, and **Bayer 4×4** dithering.
  - Corner **flood-fill background removal** (preserves interior white highlights/eyes!) + automatic border trimming.
  - **Max Colors** simplification plus Brightness / Contrast / Saturation adjustments.
- **Full Pattern Studio (Click Any Bead Render)**
  - Interactive **Paint**, **Erase**, and **Eyedropper** tools with **Undo / Redo**.
  - Click any color in the **Colors Used (BOM)** list to highlight only that color on the board while building.
  - **Split Boards / Quadrants & Pairs** tab showing every board individually with stitch notes (`← Joins Q1`, `↓ Joins Q3`).
  - One-click **Save Overview PNG**, **Save Individual Quadrant/Pair PNGs**, **Save All (ZIP)** (overview + all tiles + CSV shopping list + JSON metadata — zero external libraries), **Export CSV**, and **Print Sheet** (multi-page print-friendly PDF view).
  - Right-click **any** image on the web → **Convert to Fuse Bead Pattern**.

---

## Option 1: Install as a Chrome Extension

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked**.
4. Select this folder: `fuse-bead-studio`.
5. Pin **Fuse Bead Studio** from the puzzle-piece menu, then search on [Google Images](https://www.google.com/imghp).
6. Click any bead render beside a search result to open the full Pattern Studio and export quadrants/pairs!

---

## Option 2: Host Standalone on a Synology NAS

Because the Pattern Studio, bead engine, palettes, ZIP bundler, and exporter have **zero build steps and zero external dependencies**, you can host this exact folder directly on Synology **Web Station**:

1. Copy the `fuse-bead-studio` folder to your NAS (e.g. `/volume1/web/fuse-bead-studio`).
2. Open **Web Station** → ensure a static web portal serves `/web/fuse-bead-studio` (Nginx or Apache).
3. Browse to `http://<your-synology-ip>/fuse-bead-studio/` (automatically redirects to `studio/studio.html`).
4. Settings automatically fall back from `chrome.storage` to browser `localStorage`.

> Note: The standalone web app lets you upload, drag-and-drop, paste (`Ctrl+V`), or load image URLs and export quadrants/pairs/ZIPs. For the live **Google Images side-by-side** experience, use the Chrome Extension mode above.

---

## Project Structure

```
fuse-bead-studio/
├── manifest.json              # Chrome Extension Manifest V3 config
├── icons/                     # Generated 16, 48, and 128 px PNG icons
├── background/
│   └── service-worker.js      # Context menu, CORS-safe thumbnail fetch, Studio launcher
├── content/
│   ├── content.css            # Scoped Google Images side-by-side styles
│   └── content.js             # Google Images live renderer + Shadow DOM control bar
├── popup/
│   ├── popup.html             # Quick settings & Google Images search launcher
│   ├── popup.css
│   └── popup.js
├── shared/
│   ├── palettes.js            # Perler, Artkal S, Hama Midi & CIE Lab color math
│   ├── storage.js             # chrome.storage.local <-> localStorage adapter
│   ├── bead-engine.js         # Auto-fit stitching, bg removal, box downsample, dithering, renderer
│   ├── zip.js                 # Zero-dependency pure-JS ZIP archive writer
│   └── exporter.js            # Overview PNG, Quadrant/Pair tile PNGs, ZIP, CSV, Print sheet
├── studio/
│   ├── studio.html            # Full Pattern Studio & Board Splitter
│   ├── studio.css
│   └── studio.js
├── index.html                 # Entry point for Synology / static web hosting
└── generate_icons.py          # Regenerates crisp pixel-bead PNG icons
```
