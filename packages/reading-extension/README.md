# Hackson Zhihu Reading Pet — DOM probe and sidebar connection

Independent Chrome Manifest V3 workspace. This increment is a **DOM diagnostic extension**, not the finished pet. It does not modify the existing Hackson app or backend.

## Status

- Phase 1 inspection complete: workspace integration, available GLB assets, backend authentication and permissions inspected.
- Phase 2 implementation complete: content script, background worker, toolbar popup, visible article extraction, stable text-block IDs and in-tab DOM references, MutationObserver and SPA URL detection.
- **Live Chrome/Zhihu acceptance pending**: native Chrome automation lacks Computer Use permission; the available in-app browser redirects Zhihu to sign-in. Local synthetic DOM tests are not evidence of successful injection on a real Zhihu article.
- Phases 3–7 intentionally not started: no floating UI, Shadow DOM, model rendering, IndexedDB reading memory, backend sync, semantic analysis, reading-position tracking, context recovery, dot matrix or circle selection.

## Build and load

From the repository root:

```sh
npm install
npm run build --workspace @cityu/reading-extension
npm run test --workspace @cityu/reading-extension
```

In Chrome:

1. Open `chrome://extensions` and enable Developer mode.
2. Choose **Load unpacked** and select **the `dist` directory**, not this package root:

   `/Users/liyijun/Desktop/CityU-Hackson/packages/reading-extension/dist`

3. Open an independently accessible, normally authenticated Zhihu answer at `https://www.zhihu.com/question/<id>/answer/<id>` and refresh it after loading/updating the extension. Root home, search, question lists and profile pages intentionally do not count as articles.
4. Click the extension toolbar icon, then **读取当前文章**. A successful report has `ready` (or `partial` with explicit missing fields), title, author, paragraph count, image count and live DOM reference count. Expand the paragraphs to compare the text with the page.
5. If the page asks for sign-in or verification, complete the site's normal flow yourself. The extension never dismisses gates, expands restricted content, requests hidden article APIs or reads cookies.

The source popup HTML references compiled scripts. Load `dist/manifest.json`; do not attempt to open the source popup as a regular web page.

## Permissions and privacy

The only automatic site access is the declarative content-script match `https://www.zhihu.com/*`, top frame only, `ISOLATED` world, at `document_idle`. The only additional API permission is `storage`, used for temporary connection capabilities in `chrome.storage.session`, so connections survive service-worker suspension. There are no host permission arrays, optional host grants, `tabs`, `history`, `cookies`, `scripting`, `activeTab`, remote scripts or web-accessible resources. `chrome.tabs.query` is used only for the active tab's ID to send a message, not for browsing metadata.

The worker receives only status and paragraph count for its toolbar badge. The paragraph text and original DOM nodes stay in the current content script's memory; serializable text is returned to this extension's popup on inspection. Closing/navigating away releases references. There is no persistent article storage, telemetry, fetch or backend synchronization. The user-requested sidebar bridge can return a diagnostic to the connected local Hackson page; it never scans other tabs or saves the body automatically. DOM text is rendered with `textContent`, not HTML.

**Scope deliberately excludes `zhuanlan.zhihu.com`** because the requested target is `www.zhihu.com/*`. If an article redirects to Zhihu Columns, this build will not inject there. Adding a narrow `https://zhuanlan.zhihu.com/p/*` match is a separate site-scope change for the next validated increment.

## Data contract

`ArticleDOMRegistry.extract(document, href)` returns `{ status, message, article }`:

- `article.key`: normalized allowed origin/path; query strings and fragments are discarded.
- `title`, `author`: visible DOM only; missing values remain empty and the report becomes `partial`.
- `blocks`: `{ id, kind, text, level? }`, in DOM order. Kinds are `heading`, `paragraph`, `figure`.
- `images`: local image alt/caption metadata, without fetching sources or sending image URLs.
- `registry.getElement(id)`: current original HTMLElement, retained only inside the content script, never serialized.

IDs combine article identity, normalized block content/type and repeated-text occurrence. They survive unrelated insertions and replacement DOM nodes. Editing text changes its ID. Identical paragraphs are distinguished by occurrence order, so inserting/reordering identical copies can shift those copies' identities; this diagnostic does not claim perfect document revision matching.

The lifecycle adapter throttles DOM scans (250ms) and checks the URL (750ms), handles `popstate`/`pageshow`, clears state on unsupported pages and disposes observation/timers on final page exit. It does not patch page JavaScript. Full DOM re-extraction is acceptable for this diagnostic; incremental semantic memory and IntersectionObserver reading tracking belong to later phases.

## Local DOM tests

```sh
npm run dev --workspace @cityu/reading-extension
```

Open `http://127.0.0.1:5186/tests/browser-fixture.html`. This **synthetic fixture** uses actual browser DOM APIs with the production extractor/lifecycle modules. It does not load the Chrome extension or authenticate to Zhihu. Green tests cover extraction, hidden text, nested blocks, captions, IDs, references, insertions, replacements, duplicate paragraphs, login gates, unsupported pages, MutationObserver, SPA URL changes and disposal.

The eight Node tests rebuild and validate the manifest/package, deterministic IDs and worker message trust boundaries. Browser fixture results must be inspected separately; `npm test` does not silently claim to run them.

## Existing assets and backend

Candidate: `../tree-js/assets/models/liukanshan-wave.glb` — 23,651,220 bytes, 16 meshes, one 19-joint skin, `Wave` clip. It is the existing Liu Kanshan asset, not a substitute character. No explicit external redistribution authorization was located. Confirm authorization before bundling/distributing it. Idle/thinking/talking clips are not present in this file and need later authoring/control. This build does not copy or expose the model.

Existing APIs include `/api/v2/collections`, `/api/v2/items`, `/api/v2/search` and `/api/knowledge/classify`; see `apps/api/app/api/knowledge_routes.py` and `knowledge_classification.py`. They authenticate with the backend's server token. The web app's Vite server adds that token in its proxy. The extension must not reuse it in a client bundle. A later explicitly opted-in sync flow needs a safe extension/user authentication boundary and narrowly scoped backend access; no new API or auth bypass is added here.

See [phase report](docs/phase-report.md) and [manual acceptance checklist](docs/acceptance.md).

## Chrome references

- [Content script manifest, matching and isolated worlds](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts)
- [Load an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)


## One-click entry from the Hackson sidebar (0.2.0)

In the main Hackson app, choose **知乎网页**. A reading launcher now appears above the existing saved-webpage interface. After the one-time Chrome installation, **打开知乎并连接** opens an optional supplied www.zhihu.com URL (otherwise the homepage) in a dedicated tab. Read/sign in normally and select a standalone answer in that tab. Returning to the still-open Zhihu sidebar reads the connected tab; **读取连接的文章** is also available. Results include title, author, paragraphs and images. **保存到本地知识区** explicitly stores/updates that URL in the existing KnowledgeStore. No automatic backend sync is added.

The launcher detects an absent extension and expands installation steps. The main app's `predev` / `prebuild` build this package and generate `public/reading-extension.zip`; the sidebar download link serves only the compiled extension files. The current build script uses the system `zip` utility (available on this Mac). On first installation unzip the download and load the extracted directory in Chrome. The source `dist` folder can also be loaded directly. For an existing 0.1 install, remove it and load 0.2 because the new public manifest key establishes a stable development extension ID. Later 0.2 builds keep the same key/ID.

`externally_connectable` enables web messages only from localhost/127.0.0.1; the worker further restricts callers to exact ports 5173/5174/5175, top-level pages and their own tab. This does not add local content scripts or backend host access. Other extensions are not allowed. A random per-app-tab capability binds reads to the tab created through that caller's Open action. It expires in 30 minutes; Chrome session storage preserves it across worker suspension and clears it on browser exit. There is no caller-controlled read tab ID. Refreshing the app loses its in-memory token; click Open again to reconnect.

The stable manifest key is a **public identifier**, not a secret or an API credential. Messages follow Chrome's [webpage-to-extension messaging](https://developer.chrome.com/docs/extensions/develop/concepts/messaging) and [stable development ID](https://developer.chrome.com/docs/extensions/reference/manifest/key) mechanisms.

Verification: eight extension unit/contract tests and 61 existing app tests passed, main build passed; desktop/mobile no-extension UI, wrong-host rejection and the ZIP download verified in the browser. Full installed-Chrome/Zhihu integration remains pending; no unsupported browser, login page or empty result is represented as a successful article capture.
