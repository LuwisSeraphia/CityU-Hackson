# Phase 2 acceptance — before any mascot or AI work

## Automated / local checks

- [x] `npm run test --workspace @cityu/reading-extension`: build + 4 Node tests.
- [x] Synthetic browser fixture: 15 checks passed, no warning/error console entries.
- [x] Only `https://www.zhihu.com/*` is matched, not unrestricted web access.
- [x] No remote code, fetch, persistent article storage or embedded backend/model-provider keys.

## Real Chrome extension checks — pending

These cannot be substituted with the local fixture or a DevTools DOM read.

- [ ] Load `dist` through Chrome's Load unpacked; manifest and worker show no extension errors.
- [ ] On a normally accessible `www.zhihu.com/question/<id>/answer/<id>` page, popup receives content-script data (not a disconnected error).
- [ ] Compare title, author, 3 paragraph excerpts and figure captions against the visible article; verify no sidebar/comments/recommended feed is included.
- [ ] Scroll and expand only normally accessible content yourself; inspect again to verify added paragraphs appear. Reading-position tracking is not implemented yet.
- [ ] Navigate to a different independent answer via normal SPA navigation; the article key changes, and previous paragraphs are absent.
- [ ] Navigate to the home/search/profile page; popup reports unsupported and worker clears its badge.
- [ ] Refresh the article; unchanged text produces the same IDs.
- [ ] Verify no article requests to the Hackson backend in extension DevTools.
- [ ] Other websites have no content script or injected UI.
- [ ] Reload the extension, refresh the article and repeat a successful inspection.

Record only the article URL, counts, missing fields, extension errors and a diagnostic screenshot. Do not send private article text, cookies, account details or access tokens for troubleshooting.

## Gates observed in this environment

- Native Chrome control: Computer Use permission not granted. Extension loading was not attempted through another automation mechanism.
- In-app browser: visiting `https://www.zhihu.com/` redirected to `https://www.zhihu.com/signin?next=%2F`. No sign-in/verification bypass attempted.

Phase 3 is on hold until the above actual Chrome/Zhihu probe succeeds. Later phases can use the registry's IDs/nodes; they must not infer argument/evidence relationships from this diagnostic's structural blocks.
