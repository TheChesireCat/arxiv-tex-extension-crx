'use strict';

/**
 * Extracts the paper title from the current arxiv.org/abs/* page.
 * Tries multiple strategies in order of reliability.
 */
function extractTitle() {
  // 1. Meta citation_title — most reliable, always present
  const metaCit = document.querySelector('meta[name="citation_title"]');
  if (metaCit?.content?.trim()) return metaCit.content.trim();

  // 2. Open Graph title — strips the "[CATEGORY] " prefix arxiv adds
  const metaOG = document.querySelector('meta[property="og:title"]');
  if (metaOG?.content) {
    const raw = metaOG.content.trim();
    // arxiv og:title format: "Title Text"  (clean) or "[cs.AI] Title Text"
    const stripped = raw.replace(/^\[[^\]]+\]\s*/, '').trim();
    if (stripped) return stripped;
  }

  // 3. DOM selectors — legacy layout
  const domSelectors = [
    'h1.title.mathjax',
    'h1.title',
    '#abs > h1',
    'h1[class*="title"]',
  ];
  for (const sel of domSelectors) {
    const el = document.querySelector(sel);
    if (el) {
      const text = el.innerText.replace(/^Title:\s*/i, '').trim();
      if (text) return text;
    }
  }

  // 4. document.title — last resort, format varies
  const dt = document.title;
  // Typical formats:
  //   "[1803.03697] Community Interaction and Conflict on the Web"
  //   "Community Interaction and Conflict on the Web - arXiv"
  const m1 = dt.match(/^\[\d[\d.]+(?:v\d+)?\]\s+(.+?)(?:\s*[-–]\s*arXiv.*)?$/i);
  if (m1) return m1[1].trim();
  const m2 = dt.match(/^(.+?)\s*[-–]\s*arXiv/i);
  if (m2) return m2[1].trim();

  return null;
}

/**
 * Extracts the arxiv ID from the current URL.
 */
function extractArxivId() {
  // URL path: /abs/1803.03697  or  /abs/hep-th/0512156
  const m = location.pathname.match(/\/abs\/(.+)/);
  if (m) return m[1].replace(/\/$/, '');

  const metaId = document.querySelector('meta[name="citation_arxiv_id"]');
  if (metaId?.content?.trim()) return metaId.content.trim();

  return null;
}

// ── Respond to popup requests ─────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'GET_PAPER_INFO') {
    sendResponse({
      title:   extractTitle(),
      arxivId: extractArxivId(),
    });
    return false;
  }
});

// ── Proactively push page info to background cache on load ────────────────────

(function init() {
  const title   = extractTitle();
  const arxivId = extractArxivId();
  if (title && arxivId) {
    chrome.runtime.sendMessage({ type: 'PAGE_INFO', title, arxivId });
  }
})();
