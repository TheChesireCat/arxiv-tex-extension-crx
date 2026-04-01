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
  return id.replace('/', '-');
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function buildFilename(arxivId, title, includeDate) {
  const idPart    = formatArxivId(arxivId);
  const titlePart = slugify(title);
  const datePart  = includeDate ? `-${todayISO()}` : '';
  return `arXiv-${idPart}-${titlePart}${datePart}.tar.gz`;
}

// ── DOM refs ──────────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

const elMainUI      = $('mainUI');
const elNotArxiv    = $('notArxiv');
const elPaperTitle  = $('paperTitle');
const elArxivId     = $('arxivId');
const elFilename    = $('filenamePreview');
const elDateToggle  = $('dateToggle');
const elTodayLabel  = $('todayLabel');
const elDownloadBtn = $('downloadBtn');
const elStatus      = $('statusMsg');
const elFolder      = $('folderDisplay');
const elClearBtn    = $('clearFolderBtn');
const elHistSection = $('historySection');
const elHistList    = $('historyList');

// ── State ─────────────────────────────────────────────────────────────────────

const state = {
  arxivId:       null,
  title:         null,
  includeDate:   false,
  currentFolder: null,
  folderHistory: [],
};

// ── Render ────────────────────────────────────────────────────────────────────

function renderFilename() {
  if (!state.arxivId || !state.title) { elFilename.textContent = '—'; return; }
  elFilename.textContent = buildFilename(state.arxivId, state.title, state.includeDate);
}

function renderFolder() {
  if (!state.currentFolder) {
    elFolder.textContent = 'Will prompt on first download';
    elFolder.className   = 'folder-box unset';
    elFolder.title       = '';
    elClearBtn.hidden    = true;
    return;
  }
  const f = state.currentFolder;
  elFolder.textContent = f.label || f.absPath;
  elFolder.className   = 'folder-box';
  elFolder.title       = f.absPath +
    (f.isOutsideDownloads ? '\n(outside Downloads — save dialog will appear)' : '');
  elClearBtn.hidden = false;
}

function renderHistory() {
  if (!state.folderHistory.length) { elHistSection.hidden = true; return; }
  elHistSection.hidden = false;
  elHistList.innerHTML = '';

  for (const entry of state.folderHistory) {
    const li   = document.createElement('li');
    li.className = 'history-item';

    const path = document.createElement('span');
    path.className = 'history-path' +
      (state.currentFolder?.absPath === entry.absPath ? ' active' : '');
    path.textContent = entry.label || entry.absPath;
    path.title = entry.absPath;

    const btn = document.createElement('button');
    btn.className   = 'use-btn';
    btn.textContent = state.currentFolder?.absPath === entry.absPath ? 'Active' : 'Use';
    btn.disabled    = state.currentFolder?.absPath === entry.absPath;
    btn.addEventListener('click', () => setFolder(entry));

    li.appendChild(path);
    li.appendChild(btn);
    elHistList.appendChild(li);
  }
}

function setStatus(msg, type = 'info') {
  elStatus.textContent = msg;
  elStatus.className   = `status ${type}`;
}

// ── Actions ───────────────────────────────────────────────────────────────────

function setFolder(entry) {
  chrome.runtime.sendMessage({ type: 'SET_FOLDER', folderEntry: entry }, (resp) => {
    if (resp?.ok) {
      state.currentFolder = entry;
      renderFolder();
      renderHistory();
      setStatus('Folder updated.', 'success');
    } else {
      setStatus(`Could not set folder: ${resp?.error || 'unknown'}`, 'error');
    }
  });
}

function clearFolder() {
  chrome.runtime.sendMessage({ type: 'SET_FOLDER', folderEntry: null }, (resp) => {
    if (resp?.ok) {
      state.currentFolder = null;
      renderFolder();
      renderHistory();
      setStatus('Folder cleared — will prompt on next download.', 'info');
    }
  });
}

function handleDownload() {
  if (!state.arxivId || !state.title) return;
  elDownloadBtn.disabled = true;
  setStatus('Starting…', 'info');

  chrome.runtime.sendMessage(
    { type: 'DOWNLOAD', payload: { arxivId: state.arxivId, title: state.title, includeDate: state.includeDate } },
    (resp) => {
      elDownloadBtn.disabled = false;
      if (!resp) { setStatus('No response from background.', 'error'); return; }
      if (resp.ok) {
        setStatus('Download started!', 'success');
      } else {
        setStatus(resp.error || 'Download failed.', 'error');
      }
    }
  );
}

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  elTodayLabel.textContent = `(${todayISO()})`;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) { elNotArxiv.hidden = false; return; }

  const arxivMatch = tab.url.match(/arxiv\.org\/abs\/(.+)/);
  if (!arxivMatch) { elNotArxiv.hidden = false; return; }

  elMainUI.hidden = false;

  const arxivId = arxivMatch[1].replace(/\/$/, '');

  // Try background cache first, then content script, then inject on demand
  let pageInfo = await new Promise(resolve =>
    chrome.runtime.sendMessage({ type: 'GET_CACHED_PAGE_INFO', tabId: tab.id }, resolve)
  );

  if (!pageInfo?.title) {
    pageInfo = await new Promise(resolve => {
      chrome.tabs.sendMessage(tab.id, { type: 'GET_PAPER_INFO' }, (resp) => {
        resolve(chrome.runtime.lastError ? null : resp);
      });
    });
  }

  if (!pageInfo?.title) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      await new Promise(r => setTimeout(r, 200));
      pageInfo = await new Promise(resolve => {
        chrome.tabs.sendMessage(tab.id, { type: 'GET_PAPER_INFO' }, (resp) => {
          resolve(chrome.runtime.lastError ? null : resp);
        });
      });
    } catch (_) { pageInfo = null; }
  }

  state.arxivId = pageInfo?.arxivId || arxivId;
  state.title   = pageInfo?.title   || null;

  elArxivId.textContent    = `arXiv:${state.arxivId}`;
  elPaperTitle.textContent = state.title || '(title not found — ID used as filename)';
  if (!state.title) { state.title = state.arxivId; setStatus('Could not extract title.', 'info'); }

  elDownloadBtn.disabled = false;
  renderFilename();

  const bgState = await new Promise(resolve =>
    chrome.runtime.sendMessage({ type: 'GET_STATE' }, resolve)
  );
  state.currentFolder = bgState?.currentFolder || null;
  state.folderHistory = bgState?.folderHistory || [];
  renderFolder();
  renderHistory();

  // Restore date pref
  const prefs = await chrome.storage.local.get('prefDate');
  if (prefs.prefDate) { state.includeDate = true; elDateToggle.checked = true; renderFilename(); }
}

// ── Event listeners ───────────────────────────────────────────────────────────

elDateToggle.addEventListener('change', () => {
  state.includeDate = elDateToggle.checked;
  chrome.storage.local.set({ prefDate: state.includeDate });
  renderFilename();
});

elDownloadBtn.addEventListener('click', handleDownload);
elClearBtn.addEventListener('click', clearFolder);

// ── Run ───────────────────────────────────────────────────────────────────────

init().catch((err) => {
  console.error('[arXiv TeX popup]', err);
  elNotArxiv.hidden = false;
  elMainUI.hidden   = true;
});
