# arXiv TeX Downloader

A Chrome extension that downloads the LaTeX source of any arXiv paper directly from the abstract page, with smart filenames derived from the paper's ID and title.

## What it does

When you're on an arXiv abstract page (`arxiv.org/abs/…`), click the extension icon to download the paper's TeX source bundle from `arxiv.org/src/…`. The downloaded file is automatically named using the arxiv ID (as-is, with version) and a slugified version of the paper title:

```
arXiv-2502.04577v1-position-aware-automatic-circuit-discovery.tar.gz
```

You can optionally append today's date as a suffix:

```
arXiv-2502.04577v1-position-aware-automatic-circuit-discovery-2026-04-01.tar.gz
```

## Features

- **Smart filenames** — arxiv ID + slugified title, no manual renaming needed
- **Persistent save folder** — pick a folder once per session; all subsequent downloads go there silently with no dialog
- **Folder history** — up to 10 previously used folders are bookmarked and available as one-click shortcuts in the popup
- **Change folder** — a button in the popup lets you clear the current folder so the next download prompts for a new location
- **Date suffix toggle** — optionally append `YYYY-MM-DD` to the filename
- **PDF detection** — if a paper has no TeX source (PDF-only submission), the extension alerts you instead of downloading

## Installation

This extension is not on the Chrome Web Store. Load it manually:

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (toggle in the top-right corner)
4. Click **Load unpacked**
5. Select the repository folder (`13-arxiv-tex-extension-crx/`)

The extension icon (a small red `arX` badge) will appear in your toolbar.

## Usage

1. Navigate to any arXiv abstract page, e.g.:  
   `https://arxiv.org/abs/2502.04577`

2. Click the extension icon — the popup shows:
   - The paper title and arxiv ID
   - A preview of the filename that will be used
   - A checkbox to append today's date
   - A **Download TeX Source** button
   - The currently selected save folder (or a note that you'll be prompted)
   - A list of previously used folders

3. Click **Download TeX Source**:
   - **First download:** Chrome opens a save dialog — navigate to your preferred folder and confirm. That folder is remembered for the rest of the browser session.
   - **Subsequent downloads:** the file goes directly to the same folder with no dialog.

4. To save to a different folder, click **Change folder** in the popup. The next download will prompt for a new location, which then becomes the new default for the session.

5. To reuse a folder from a previous session, click **Use** next to any entry in the *Past Folders* list.

## File naming

| Component | Example |
|---|---|
| Prefix | `arXiv-` |
| arxiv ID (as-is) | `2502.04577v1` |
| Slugified title | `position-aware-automatic-circuit-discovery` |
| Optional date | `-2026-04-01` |
| Extension | `.tar.gz` (or `.gz` for single-file submissions) |

Full example: `arXiv-2502.04577v1-position-aware-automatic-circuit-discovery-2026-04-01.tar.gz`

For legacy-format IDs (e.g. `hep-th/0512156`), the `/` is replaced with `-`:  
`arXiv-hep-th-0512156-some-paper-title.tar.gz`

## Permissions used

| Permission | Why |
|---|---|
| `downloads` | Trigger file downloads and track completion for folder capture |
| `storage` | Remember save folder across popup opens (session) and folder history (local) |
| `activeTab` | Read the URL of the current tab |
| `scripting` | Inject the content script on demand if the tab was open before the extension was installed |
| `host_permissions: *.arxiv.org` | Fetch paper metadata from the page DOM and download source files |

## Project structure

```
├── manifest.json      — MV3 extension manifest
├── background.js      — Service worker: download logic, folder tracking, storage
├── content.js         — Injected on arxiv.org/abs/* pages: extracts title and ID
├── popup.html         — Extension popup UI
├── popup.js           — Popup logic
├── libs/
│   └── untar.js       — Minimal TAR parser (reserved, not active)
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```
