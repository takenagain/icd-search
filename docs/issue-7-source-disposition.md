# Issue #7 source repair disposition

This disposition covers only the bounded source repairs against candidate
`0748b39103af0e1d8b239185879747d5e44751e5` (tree
`02fb42355690aecb5d37b2bd407e5ef48994dcc9`). The independent repair delta review
`icdex-issue7-repair-delta-review.md` was verified at SHA-256
`ba1e4733fb73c80f33aa3a8436da4be8f07c34b836f98e53358c57face16a2bb`.

## Accepted source findings

- The mobile chapter scenario must preserve horizontal-bound checks and add viewport-intersection
  assertions for the filter, checkbox and its rendered label, and matching link. It must exercise the
  checkbox through an ordinary UI action, verify its selected state and rendered results, follow the
  matching link to its actual destination heading, and verify the mobile panel's collapsed state.
  Whole-document horizontal overflow remains a separate unaccepted case.
- The local acceptance shell entry point must forward arguments to the existing rejection guard or
  reject arguments itself. The fixed inventory remains available only through the named static list
  command.
- The platform contract must state that owner-approved local Chromium, the owner-managed CA with
  ordinary certificate verification, and the lane's admitted egress policy are prerequisites. Each
  remains pending platform admission; this source change does not approve or configure a browser,
  trust store, or network policy.

## Bounded harness typing

The existing product typecheck did not include Playwright configuration/specs or the retained
JavaScript acceptance harness. `npm run typecheck` now runs the existing product config and a
dedicated strict `tsconfig.harness.json`. The harness config covers the Playwright config, all
TypeScript specs, the local gate, custody helper, closed producer adapter, reporter, and fixed-list
launcher. `sh -n` covers the shell entry point. Node declarations are pinned as a dev-only dependency
at `@types/node` 26.6.12; there are no ambient declarations or product/runtime dependencies.

The harness typecheck intentionally does not cover `web/scripts/anatomy-coverage.mjs`,
`build-data.mjs`, `build-wasm.mjs`, `measure-setup.mjs`, `precompress.mjs`, `screenshots.mjs`,
`serve.mjs`, or `sws-config.mjs`. These are product build generators, setup measurements, or
separately named preview/screenshot/config diagnostics, not the local acceptance gate. It also does
not cover the repository-level `scripts/bench-index.mjs`, `tools/anatomy/gen-body.mjs`, or
`tools/extract/extract.mjs`, which are maintenance/data-generation tools outside the harness. Those
files remain untyped and are not evidence for local acceptance; typing them is separate work.

## Source-only verification

- `npm run typecheck` passed both the product config and strict harness config.
- `npm run test:e2e:list` listed all 24 required scenarios across seven files without launching a
  browser.
- `npm run test:e2e -- --list` forwarded the option to the existing guard and exited 2 as
  unsupported. No-argument `npm run test:e2e` exited 2 at preflight with the explicit producer
  unavailable refusal.
- `sh -n web/scripts/local-ui-entrypoint.sh` and `git diff --check` passed.

No browser, app server, HTTP/API, cluster, container, provider, credentials, or runtime evidence
operations were used for these checks.

## Evidence and remaining work

The runtime evidence producer deliberately refuses because the shared platform owner has not
admitted an interface or agreed schema. Do not create a producer, receipt, lease proof, or matching
JSON path. Static/source checks can establish only that the three source findings are repaired and
the harness typecheck covers its declared files; they do not establish candidate admission or
acceptance.

The 24-case required inventory, graph/anatomy changes, static-web-server digest, and shipped catalog
revisions remain fixed. Exact-candidate runtime admission, full UI acceptance, restart/profile
verification, a real second-image rollout, and an independent bounded child review remain pending.
Source completion is not Item 6 completion and does not authorize a PR or issue closure.

## Narrow follow-up disposition on frozen source `afa2c3481321cda16c5d88547bab7954cc26cc95`

The frozen checkout adds one verified mobile assertion mismatch and two directly related
interaction gaps. `web/src/views/code.ts` renders the entry code in a separate `.chip.big` span,
then renders `d.title` alone in the visible level-one heading; the pinned ICD data identifies code
`12` as `Diseases of the respiratory system`. The mobile scenario therefore must assert the exact
heading title and, if it checks the code, locate the separately rendered `12` chip on the destination
page. The chapter link and destination navigation remain asserted.

The filter result order is classification order: `SearchEngine::filter_browse` iterates the
index's documents and appends matching entries without reordering them. The immutable scan supplied
with the review places chapter 12 at row 36 of 50 respiratory matches and row 11 of 48 folder-only
matches. The mobile results pane intentionally clips at `48dvh`, and each filter update resets the
scroll container to the top. The scenario must click the filter through its ordinary pointer action,
scroll the rendered results container to the target after filtering and again after toggling Folders
only, then assert the target's viewport intersection before its ordinary click. Existing clipping,
checkbox interaction and state/result assertions, navigation, collapse, main/panel viewport checks,
24-case inventory, strict typing and CLI guard remain in force.

This is a source-only correction. The shared platform has not admitted either Icdex lane, a producer,
or a browser; the prior admission restrictions and pending runtime gates above still apply.

### Follow-up closure map

| Verified cause | Bounded repair |
|---|---|
| The heading contains only the catalog title; code `12` is rendered in the adjacent chapter chip. | Assert the exact visible level-one title and the separate rendered `12` chip after following the matching chapter link. |
| Chapter 12 is below the clipped mobile results viewport in classification order, and each filter update resets scroll. | Use locator scrolling to bring the rendered match into view after the initial filter and after Folders only refresh; keep the viewport intersection and ordinary click. |
| Filling the filter alone does not exercise pointer hit testing. | Click the visible filter normally before filling it. |

The 24 required scenarios, exact runtime/catalog pins, and product behavior are unchanged. Exact-candidate
admission, full UI acceptance, restart/profile verification, and a real second-image rollout remain
pending; the broader unaccepted cases above are not closed by this follow-up.

### Narrow follow-up disposition on immutable source `d24743b473b838216147844deb94a5b2694d6f5c`

The remaining review gap is that the exact-text assertion for the destination chapter chip does not
assert that the chip is visible. The existing locator
`.code-head .kindline .chip.big` targets the chip inside the destination's `.code-head`: `codeView()`
constructs one such header and one matching chip for the rendered destination page. Keep this locator
unchanged, bind it once, and assert `toBeVisible()` immediately before the existing exact `12` text
assertion. This adds visibility coverage without changing selector scope, product behavior, or scenario
inventory. Runtime admission and local UI acceptance remain unavailable.
