# Phase 1 implementation roadmap — Browser extension prototype

**Status:** Approved, implemented, and verified. The acceptance criteria come from [Phase 1 in PROJECT_SPEC.md](../../PROJECT_SPEC.md#phase-1--browser-extension-prototype), with interaction, privacy, and permission requirements from sections 8–10.

## Phase 0 baseline

The pnpm workspace contains one package, `@markzen/extension`. WXT builds its React popup for Chrome MV3. Both feedback actions are disabled, and the production manifest requests zero permissions. The existing Node smoke test checks the built popup and manifest, and CI runs the root verification commands. Lint, strict type-checking, build, and the one smoke test passed with the Turbo cache bypassed during planning. Chrome toolbar rendering and a hosted CI run remain unverified. [Phase 0 progress](../PROGRESS.md)

## Scope and design

The prototype lets a user explicitly start feedback on the active tab, select an element, save a comment with optional technical context, and view or delete saved entries in the popup. It supports top-level HTTP and HTTPS pages, including the local demo. Numbered pins belong to the active feedback session. The feedback records persist across reloads and Chrome restarts.

Phase 2 owns screenshot capture and preview, saved-pin restoration, detached pins, robust element fingerprinting, SPA navigation, scroll and resize repositioning, and the shared `feedback-core` package. Backend, dashboard, widget, authentication, synchronization, and deployment belong to later phases.

## Implementation sequence

File paths are relative to the repository root. Complete each task and run its checks before moving to the next.

### 1. Wire popup activation and create the local demo

- [x] Update `apps/extension/wxt.config.ts` and `apps/extension/entrypoints/popup/{main.tsx,popup.css}`. Add `apps/extension/entrypoints/background.ts`, `apps/extension/entrypoints/feedback.content.ts`, and a typed message module under `apps/extension/src/feedback/`.
- [x] Use `activeTab`, `scripting`, and `storage`. On **Start Feedback**, inject the WXT runtime-registered content script into the active tab's top frame in the isolated world. Use the content script to report current state to the popup and handle **Stop Feedback**. Keep a single controller per document and handle repeated requests, closed or changed tabs, and denied injection. A status check and **View Feedback** need no injection. [WXT runtime scripting](https://wxt.dev/guide/essentials/scripting) · [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
- [x] Add `apps/extension/tests/fixtures/demo/{index.html,second.html}` and a loopback-only static server at `apps/extension/tests/serve-demo.mjs`, exposed as `pnpm --filter @markzen/extension demo`. Include a normal link, a focusable button, a nested target, and synthetic sensitive query and input values. Update `apps/extension/tests/manifest.test.mjs` to retain the Phase 0 popup assertions and check the exact production permission set, the bundled worker, and the absence of host permissions and declarative content scripts.

**Check:** Run lint, type-check, build, and tests. Open the production build in Chrome and verify start, stop, repeat start, and the unsupported-page response.

### 2. Add element selection and the isolated form

- [x] Build the selector, overlay, and pin rendering under `apps/extension/src/feedback/` using a Shadow DOM container. Highlight the hovered or keyboard-focused target. Handle clicks and the keyboard selection action only in selection mode and exclude Markzen UI from hit testing. Temporarily intercept selection clicks so a link can be selected without following it. Keep host element styles and layout intact.
- [x] Selecting an element opens a form with an optional title and fallback, a required description, priority, category, **Submit**, and **Cancel**. Show a provisional numbered pin. Cancel clears the draft and returns to selection. Escape and **Stop Feedback** exit the session, remove the overlay, pins, and listeners, and restore focus when the previously focused element still exists. Register teardown for document departure or content-script invalidation so returning to a cached page cannot leave active interception.

**Depends on:** Task 1. **Check:** Use the fixture's nested target, link, and focusable button to exercise pointer and keyboard selection, focus, cancel, Escape, reload, and host interaction after exit.

### 3. Persist feedback and enable viewing and deletion

- [x] Add context capture and storage modules under `apps/extension/src/feedback/`. On selection, prepare a preview with the page URL stripped of credentials, query, and fragment, page title, available browser and OS details, screen and viewport metrics, scroll and selection coordinates, target tag, a best-effort CSS selector and safe identifier, bounding rectangle, element-relative position, and timestamp. Allow the user to omit the context before saving. Exclude host input values, arbitrary attributes, page markup, cookies, headers, and browsing history.
- [x] Validate messages at the worker boundary. Allow the injected top frame to save its draft and allow the extension popup to list and delete. Give each draft a stable client-generated ID and use one `chrome.storage.local` key per record so retries update the same record and independent saves avoid a shared-list overwrite. Restrict direct storage access to trusted extension contexts. Confirm a save after the write succeeds, retain the draft on failure, and render captured and entered text as plain text. Keep the popup list independent of the active tab and use the worker's stored records as the source of truth. [Chrome storage API](https://developer.chrome.com/docs/extensions/reference/api/storage) · [Service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)
- [x] Replace the popup's Phase 0 placeholder copy with working feedback controls and saved-feedback empty, loading, and error states. Enable **View Feedback** and per-entry deletion. After a successful save, keep its numbered pin visible until the current session ends and allow another selection.

**Depends on:** Task 2. **Check:** Save a valid entry, reject an empty description, retry a failed write, verify two distinct saves and one record for a repeated submit, then restart Chrome and delete an entry.

### 4. Verify the complete prototype and document it

- [x] Add focused automated coverage under `apps/extension/tests/` for URL redaction, draft validation, retry-safe persistence, and record deletion. Keep all automated checks reachable via `pnpm test`, and update the extension package and lockfile only as required. Use the deterministic demo for browser checks.
- [x] Update `README.md`, `docs/PROGRESS.md`, and relevant architecture and security notes with setup, demo controls, stored fields, limitations, and actual verification results.

**Depends on:** Tasks 1–3. **Check:** Run `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` from the repository root. Verify the production build unpacked in Chrome using the acceptance checks below.

## Acceptance and browser verification

1. **Explicit activation.** Load `apps/extension/.output/chrome-mv3` unpacked and start the demo. Confirm the page has its normal behavior before clicking **Start Feedback**. Start twice and verify one overlay in the active tab and none in a second tab. Try starting from `chrome://extensions` and verify a clear error with no stuck active state.
2. **Select and submit.** Hover a nested target, select the demo link without following it, and confirm the numbered pin and form. Repeat using a keyboard-focused target. Enter a description, choose a priority and category, submit, and verify confirmation and the saved entry in **View Feedback**. Save a second entry and confirm a different session pin number.
3. **Privacy and persistence.** Use the demo's synthetic sensitive values. Verify the saved context excludes the query, fragment, and input value. Save another entry with context omitted. Fully exit Chrome, reopen the same profile and unpacked build, and verify both records remain. Delete one, reopen the popup, and confirm the other remains and the deleted entry stays removed.
4. **Restore normal page behavior.** Exercise form Cancel, Escape during selection and during drafting, popup Stop, and a document reload. Verify that exit paths leave zero overlays or pins, normal link navigation and button clicks work, no draft is saved, and starting again works. Check that the selection overlay does not alter the demo layout.
5. **Regression gate.** All root checks pass. Record Chrome and Node versions, each manual result, and any limitations in `docs/PROGRESS.md`.

See [progress](../PROGRESS.md#phase-1--browser-extension-prototype) for verification results.
