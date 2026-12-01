# Phase 1 / Phase 2 report

## Phase 1 — inspection complete

Files added: workspace `package.json`, this package's `README.md`, `docs/phase-report.md`, `docs/acceptance.md`. Repository `package-lock.json` registers the workspace and reuses installed Vite/esbuild. No existing app/scene/backend implementation changed in this task.

Inspected: root npm workspaces, `@cityu/tree-js`, `@cityu/agent-chat`, GLB JSON chunks, backend knowledge endpoints and authentication, root Vite API proxy. The 19-bone Liu Kanshan Wave asset is technically reusable, but distribution authorization and thinking/talking animation remain unresolved.

Permissions: read-only repository inspection; no extension permissions required for inspection. For later content scripts, use only the exact requested www.zhihu.com HTTPS scope.

Tests: GLB header/JSON verified locally (16 meshes, 19 joints, Wave); workspace dependency lock update offline; current Chrome MV3 content-script/load-unpacked documentation checked.

Screenshot: [Zhihu access gate](screenshots/zhihu-access-gate.jpg). Native Chrome control was denied by the environment's missing Computer Use permission. This is not evidence of a model rendered in an extension.

Remaining: browser runtime integration must be confirmed by loading the built extension; model authorization must be confirmed before Phase 4 distribution.

## Phase 2 — implementation and local validation complete; live acceptance pending

Files added:

- `manifest.json`, `src/background.js`, `src/content.js` — MV3 wiring, worker badge, isolated read-only DOM bridge.
- `src/dom/identity.js`, `extract.js`, `probe.js` — scope/IDs, extraction with current DOM references, mutation/navigation lifecycle.
- `popup.html`, `popup.css`, `src/popup.js` — extension toolbar diagnostic; no floating page UI.
- `scripts/build.mjs`, `vite.config.js` — standalone unpacked output and local fixture development.
- `tests/identity.test.js`, `extension.test.js`, `browser-fixture.html`, `browser-fixture.js` — security/identity/worker tests and real browser DOM fixture.
- `docs/screenshots/` — actual test/gate captures.

Permissions: `content_scripts.matches = ["https://www.zhihu.com/*"]`; top frame only; no additional permission arrays, backend hosts, history, cookies, storage or tab-metadata access. `zhuanlan.zhihu.com` is not included.

Tests performed:

- Extension build succeeded; four Node tests passed.
- Fifteen browser fixture checks passed using the production extractor/lifecycle code.
- Fixture browser console had no warnings or errors.
- Existing main app production build verified separately after adding the package.
- Chrome installation, worker execution and actual Zhihu article DOM extraction are **not verified**. Native permission and the observed site sign-in gate prevent claiming that result.

Screenshots:

![Local synthetic DOM test summary](screenshots/phase-2-dom-summary.jpg)

[Full fixture results](screenshots/phase-2-dom-fixture.jpg). This fixture is explicitly labeled synthetic; it does not imitate a live acceptance result.

Remaining: complete `acceptance.md` in ordinary Chrome. Then proceed sequentially to Shadow DOM floating shell (Phase 3), authorized Liu Kanshan rendering (4), IntersectionObserver reading tracking (5), local IndexedDB/incremental reading memory and context recovery (6), and Dot Matrix/circle-to-recall (7). No implementation from those later phases is bundled in this increment.


## Follow-up — requested sidebar integration (0.2.0)

Files: `src/sidebar-bridge.js`, `src/bridge-config.js`, manifest and build script; main app `src/knowledge/ReadingExtensionClient.js`, `ZhihuReadingLauncher.js`, `KnowledgePanel.js`, responsive styles, root build/dev lifecycle scripts and lockfile. The Phase 1/2 report above describes the original baseline; this requested increment adds a sidebar connection without starting mascot/AI work.

Permissions: adds only `storage` for short-lived connection capability metadata, plus a localhost-only externally-connectable channel with stricter worker origin/port/frame checks. No new target website, tab-list enumeration, backend host or article persistence in the extension. The user explicitly saves into the original local app store when wanted.

Tests: eight extension tests pass, including origin/frame rejection, unauthorized tab/capability rejection, worker restart/expiry, public-key identity and disconnected browser behavior. All 61 existing app tests, syntax/import checks and production build pass. Browser tests verified the sidebar's unavailable-extension state, URL rejection, ZIP download and 390px layout; console had no warnings/errors. Screenshots are in root `output/reading-sidebar/`.

Live installation/real article message flow is still pending due to the previously observed native Chrome permission and Zhihu login gates. The temporary UI verification server on port 5175 was stopped after verification.
