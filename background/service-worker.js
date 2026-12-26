/**
 * Fuse Bead Studio — MV3 Service Worker
 * Stateless background coordinator (all state persisted in chrome.storage.local):
 *  - Registers "Convert Image to Fuse Bead Pattern" context menu item
 *  - Proxies thumbnail image fetches to avoid canvas CORS tainting
 *  - Opens the full Pattern Studio tab preloaded with a selected image
 */
'use strict';

const PENDING_PREFIX = 'fbsPending_';
const MENU_ID = 'fbs-convert-image';

async function ensureContextMenu() {
  try {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Convert to Fuse Bead Pattern',
      contexts: ['image'],
    });
  } catch (err) {
    console.warn('Fuse Bead Studio: contextMenu setup failed', err);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureContextMenu();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureContextMenu();
});

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchImageAsDataUrl(url) {
  if (!url || typeof url !== 'string') {
    throw new Error('Missing image URL');
  }
  if (url.startsWith('data:image/')) {
    return url;
  }

  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'force-cache',
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching image`);
  }
  const contentType = response.headers.get('content-type') || 'image/png';
  const buffer = await response.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  return `data:${contentType.split(';')[0]};base64,${base64}`;
}

async function openStudioWithPayload(payload) {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const key = `${PENDING_PREFIX}${id}`;

  // Clean up stale pending payloads (> 10 minutes old)
  try {
    const all = await chrome.storage.local.get(null);
    const staleKeys = [];
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const k of Object.keys(all)) {
      if (k.startsWith(PENDING_PREFIX)) {
        const ts = parseInt(k.slice(PENDING_PREFIX.length).split('_')[0], 10);
        if (!Number.isFinite(ts) || ts < cutoff) {
          staleKeys.push(k);
        }
      }
    }
    if (staleKeys.length > 0) {
      await chrome.storage.local.remove(staleKeys);
    }
  } catch (_) {
    // ignore cleanup errors
  }

  await chrome.storage.local.set({ [key]: payload });
  const studioUrl = chrome.runtime.getURL(`studio/studio.html?pending=${encodeURIComponent(id)}`);
  await chrome.tabs.create({ url: studioUrl });
  return { id, studioUrl };
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !info.srcUrl) return;
  let dataUrl = null;
  try {
    if (info.srcUrl.startsWith('data:image/')) {
      dataUrl = info.srcUrl;
    } else {
      dataUrl = await fetchImageAsDataUrl(info.srcUrl);
    }
  } catch (_) {
    // Studio can still try loading the URL or ask for permission
  }

  await openStudioWithPayload({
    title: 'Web Image Pattern',
    sourceUrl: info.srcUrl,
    dataUrl,
    pageUrl: info.pageUrl || (tab && tab.url) || '',
    createdAt: Date.now(),
  });

  // Brief badge confirmation for the user
  try {
    await chrome.action.setBadgeText({ text: 'OPEN' });
    await chrome.action.setBadgeBackgroundColor({ color: '#0284C7' });
    setTimeout(async () => {
      try {
        await chrome.action.setBadgeText({ text: '' });
      } catch (_) {
        // ignore if SW stopped
      }
    }, 2500);
  } catch (_) {
    // ignore
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'FETCH_IMAGE_DATA_URL') {
    (async () => {
      try {
        const dataUrl = await fetchImageAsDataUrl(message.url);
        sendResponse({ ok: true, dataUrl });
      } catch (err) {
        sendResponse({ ok: false, error: err.message || 'Fetch failed' });
      }
    })();
    return true;
  }

  if (message.type === 'OPEN_STUDIO') {
    (async () => {
      try {
        const res = await openStudioWithPayload(message.payload || {});
        sendResponse({ ok: true, ...res });
      } catch (err) {
        sendResponse({ ok: false, error: err.message || 'Could not open Studio' });
      }
    })();
    return true;
  }

  if (message.type === 'OPEN_STUDIO_EMPTY') {
    (async () => {
      try {
        const url = chrome.runtime.getURL('studio/studio.html');
        await chrome.tabs.create({ url });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err.message || 'Could not open Studio' });
      }
    })();
    return true;
  }

  return false;
});
