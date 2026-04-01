'use strict';

// ── Utilities ─────────────────────────────────────────────────────────────────

function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/-+$/, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

function formatArxivId(id) {
  // Keep the ID as-is (period and version intact); only replace `/` which is
  // invalid in filenames (occurs in legacy IDs like hep-th/0512156).
  return id.replace('/', '-');
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function buildFilename(arxivId, title, includeDate, ext) {
  const idPart    = formatArxivId(arxivId);
  const titlePart = slugify(title);
  const datePart  = includeDate ? `-${todayISO()}` : '';
  return `arXiv-${idPart}-${titlePart}${datePart}${ext}`;
}

// ── Default Downloads directory discovery (one-time canary) ──────────────────

let defaultDownloadsDirCache = null;

async function getDefaultDownloadsDir() {
  if (defaultDownloadsDirCache) return defaultDownloadsDirCache;

  const stored = await chrome.storage.local.get('defaultDownloadsDir');
  if (stored.defaultDownloadsDir) {
    defaultDownloadsDirCache = stored.defaultDownloadsDir;
    return defaultDownloadsDirCache;
  }

  return new Promise((resolve, reject) => {
    const canaryName = `__arxiv_tex_canary_${Date.now()}__.tmp`;
    let resolved = false;

    chrome.downloads.download(
      { url: 'data:text/plain,x', filename: canaryName, saveAs: false },
      (dlId) => {
        if (chrome.runtime.lastError || dlId === undefined) {
          reject(new Error(chrome.runtime.lastError?.message || 'Canary failed'));
          return;
        }

        const finish = (fullPath) => {
          if (resolved) return;
          resolved = true;
          const dir = fullPath.substring(0, fullPath.lastIndexOf('/'));
          defaultDownloadsDirCache = dir;
          chrome.storage.local.set({ defaultDownloadsDir: dir });
          chrome.downloads.removeFile(dlId, () => {});
          chrome.downloads.erase({ id: dlId }, () => {});
          resolve(dir);
        };

        const listener = (delta) => {
          if (delta.id !== dlId) return;
          if (delta.state?.current === 'complete' || delta.filename?.current) {
            chrome.downloads.search({ id: dlId }, (items) => {
              if (items?.[0]?.filename) {
                chrome.downloads.onChanged.removeListener(listener);
                finish(items[0].filename);
              }
            });
          }
        };
        chrome.downloads.onChanged.addListener(listener);

        setTimeout(() => {
          chrome.downloads.onChanged.removeListener(listener);
          if (!resolved) {
            chrome.downloads.search({ id: dlId }, (items) => {
              if (items?.[0]?.filename) finish(items[0].filename);
              else reject(new Error('Canary timed out'));
            });
          }
        }, 8000);
      }
    );
  });
}

// ── Probe source type via HEAD request ────────────────────────────────────────

async function checkSourceType(arxivId) {
  try {
    const resp = await fetch(`https://arxiv.org/src/${arxivId}`, { method: 'HEAD' });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/pdf'))    return { type: 'pdf',   ext: '.pdf' };
    if (ct.includes('x-eprint-tar') ||
        ct.includes('x-tar') ||
        ct.includes('gzip') ||
        ct.includes('octet-stream'))       return { type: 'targz', ext: '.tar.gz' };
    if (ct.includes('x-eprint'))           return { type: 'gz',    ext: '.gz' };
  } catch (_) {}
  return { type: 'targz', ext: '.tar.gz' };
}

// ── Page info cache (in-memory, ok to lose on SW restart) ────────────────────

const pageInfoCache = new Map(); // tabId → { title, arxivId }

// ── Folder helpers ────────────────────────────────────────────────────────────

async function buildRelPath(currentFolder, filename) {
  if (!currentFolder) {
    return { relPath: filename, useDialog: true };
  }
  if (!currentFolder.isOutsideDownloads && currentFolder.relPath !== null) {
    const rel = currentFolder.relPath
      ? `${currentFolder.relPath}/${filename}`
      : filename;
    return { relPath: rel, useDialog: false };
  }
  return { relPath: filename, useDialog: true };
}

async function recordFolder(item) {
  if (!item?.filename) return null;
  const absDir = item.filename.substring(0, item.filename.lastIndexOf('/'));

  let downloadsDir = null;
  try { downloadsDir = await getDefaultDownloadsDir(); } catch (_) {}

  let relPath = null;
  let isOutsideDownloads = true;
  if (downloadsDir && absDir.startsWith(downloadsDir)) {
    isOutsideDownloads = false;
    relPath = absDir.slice(downloadsDir.length).replace(/^\//, '');
  }

  const label = absDir.split('/').slice(-2).join('/');
  const entry = { absPath: absDir, relPath, isOutsideDownloads, label };

  await chrome.storage.session.set({ currentFolder: entry });

  const stored = await chrome.storage.local.get('folderHistory');
  const history = (stored.folderHistory || []).filter(f => f.absPath !== absDir);
  await chrome.storage.local.set({ folderHistory: [entry, ...history].slice(0, 10) });

  return entry;
}

// ── Core download ─────────────────────────────────────────────────────────────

async function initiateDownload({ arxivId, title, includeDate }) {
  const { type, ext } = await checkSourceType(arxivId);

  if (type === 'pdf') {
    throw new Error('No TeX source — only a PDF was submitted for this paper.');
  }

  const filename = buildFilename(arxivId, title, includeDate, ext);
  const url      = `https://arxiv.org/src/${arxivId}`;

  const sess    = await chrome.storage.session.get('currentFolder');
  const current = sess.currentFolder || null;

  // Ensure Downloads dir is known before the download (cached in storage.local
  // so it survives SW restarts and is available in the onChanged handler).
  try { await getDefaultDownloadsDir(); } catch (_) {}

  const { relPath, useDialog } = await buildRelPath(current, filename);

  const downloadId = await new Promise((resolve, reject) => {
    chrome.downloads.download(
      { url, filename: relPath, saveAs: useDialog, conflictAction: 'uniquify' },
      (dlId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (dlId === undefined || dlId === -1) {
          reject(new Error('Download was cancelled.'));
          return;
        }
        resolve(dlId);
      }
    );
  });

  return { downloadId, filename };
}

// ── onChanged: capture folder on completion ───────────────────────────────────

chrome.downloads.onChanged.addListener(async (delta) => {
  if (delta.state?.current !== 'complete') return;

  const items = await new Promise(resolve =>
    chrome.downloads.search({ id: delta.id }, resolve)
  );
  if (!items?.[0]) return;
  const item = items[0];

  if (item.filename?.includes('__arxiv_tex_canary_')) return;
  if (item.byExtensionId !== chrome.runtime.id) return;

  await recordFolder(item);
});

// ── Message router ────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {

    case 'PAGE_INFO':
      if (sender.tab?.id != null) {
        pageInfoCache.set(sender.tab.id, { title: msg.title, arxivId: msg.arxivId });
      }
      return false;

    case 'GET_CACHED_PAGE_INFO':
      sendResponse(pageInfoCache.get(msg.tabId) || null);
      return false;

    case 'DOWNLOAD':
      initiateDownload(msg.payload)
        .then(r  => sendResponse({ ok: true,  ...r }))
        .catch(e => sendResponse({ ok: false, error: String(e) }));
      return true;

    case 'SET_FOLDER':
      chrome.storage.session.set({ currentFolder: msg.folderEntry })
        .then(() => sendResponse({ ok: true }))
        .catch(e => sendResponse({ ok: false, error: String(e) }));
      return true;

    case 'GET_STATE':
      Promise.all([
        chrome.storage.session.get('currentFolder'),
        chrome.storage.local.get('folderHistory'),
      ]).then(([s, l]) => sendResponse({
        currentFolder: s.currentFolder || null,
        folderHistory: l.folderHistory || [],
      }));
      return true;

    default:
      return false;
  }
});

chrome.tabs.onRemoved.addListener(tabId => pageInfoCache.delete(tabId));
