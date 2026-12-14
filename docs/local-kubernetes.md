# Local Kubernetes and full-UI acceptance

Icdex runs as its production-shaped single static-web-server image in the externally managed,
retained `kind-selfhosted-dev` cluster. The shared platform owner builds the image from this exact
checkout with `docker/Dockerfile`, deploys the bundled catalog revisions, and supplies the private
candidate receipt and per-run browser lease. Icdex owns no cluster, namespace, app server, Compose
stack, or application volume.

## Stable lanes

| Lane | URL | Use |
|---|---|---|
| Manual | `https://icdex.localhost:18443` | Owner's persistent browser profile and manual testing |
| UI candidate | `https://icdex-ui.localhost:18443` | Playwright full-UI run against one exact, leased image |
| Optional override | `https://icdex-dev.localhost:18443` | Isolated filtered local source override, only when separately admitted by the platform owner |

Keep ordinary browser TLS verification enabled and trust the locally managed CA in the browser
profile. Do not use an HTTP or localhost development-server fallback. The manual lane's browser
storage remains at its stable origin. Candidate runs use their own Playwright contexts and keep
their reports/traces in a private per-run output directory.

## Commands

```sh
make build          # source build and generated static site; not local acceptance
make test-rust      # supplementary Rust unit/ranking checks
make e2e-list       # list the fixed required inventory; no browser or server starts
make local-ui-test  # exact-image UI run; requires the private current runtime receipt and lease
make test           # Rust checks plus the guarded local UI run
```

`make test-e2e` and `cd web && npm run test:e2e` are aliases for the same guarded local acceptance.
They attach only to the candidate URL above. They do not start or stop the retained app, cluster,
namespace, or storage. A missing, expired, dirty, mismatched, or unsafe receipt fails closed before
Playwright starts.

Install dependencies before entering the host browser lease: `cd web && npm ci`, then install
Chromium once if the Playwright-managed browser is absent: `cd web && npx playwright install chromium`.

Local acceptance requires a trusted Playwright Chromium, the exact source commit and tree, the
candidate image digest and deployed image digest, the shipped ICD/catalog identity, and a current
browser lease issued for the run. The platform's owner-only receipt is expected at
`~/.local/share/selfhosted-k8s/evidence/icdex-ui-active.json` (or an owner-only path below that
state root via `ICDEX_UI_RECEIPT`). Its schema is version 1 and includes:

```json
{
  "schema": 1,
  "app": "icd-search",
  "lane": "ui",
  "namespace": "icdex-ui",
  "base_url": "https://icdex-ui.localhost:18443",
  "source_sha": "<full commit sha>",
  "source_tree_sha": "<git tree sha>",
  "image_source_sha": "<full commit sha>",
  "image_source_tree_sha": "<git tree sha>",
  "image_ref": "<local Icdex image reference>",
  "image_manifest_digest": "sha256:<immutable OCI manifest digest>",
  "image_config_digest": "sha256:<immutable image config digest>",
  "deployed_config_digest": "sha256:<same config digest from the running Pod imageID>",
  "dataset_source_sha256": "<SHA-256 of data/icd11-mms-2026-01/dataset.json>",
  "catalog_source_sha256": "<SHA-256 of data/catalogs/catalogs.json>",
  "catalog_data_sha256": "<SHA-256 of ordered catalog id and verified content checksums>",
  "lease": {
    "id": "<shared lease id>",
    "file": "/home/<owner>/.local/share/selfhosted-k8s/leases/icdex-ui.json",
    "run_id": "<unique run id>",
    "owner_uid": 1000,
    "acquired_at": "<RFC 3339 timestamp>",
    "expires_at": "<RFC 3339 timestamp>",
    "released": false
  }
}
```

The receipt file must be mode `0600`; its state/evidence directories must be owned by the current
user and mode `0700`. The receipt's `run_id` names the output directory. The runner refuses to reuse
an existing run directory. `candidate.json`, Playwright traces, and the final `results.json` are
stored only in `~/.local/share/icd-search/ui-runs/<run_id>/`.

The manifest digest identifies the built immutable image. The config digest is recorded separately
because the running Pod's `imageID` reports the config digest; preflight compares that matching
digest namespace and does not compare an OCI manifest digest to a config digest.

Run acceptance through the shared platform's browser resource lease so its host budget lock remains
held for the entire Playwright process:

```sh
/path/to/selfhosted-k8s/scripts/local/lease browser -- make local-ui-test
```

Before Playwright starts, the app runner checks the live `state/host-heavy.json` browser lease and
the referenced active `state/leases/icdex-ui.json` record. It checks both again when the full
inventory finishes; a changed, released, foreign-owned, or expired lease makes the run fail.

The shared platform implementation currently does not publish an Icdex UI receipt, Icdex-specific
build/deploy command, or retained per-lane UI lease record. Until it supplies this schema with live
Pod/image evidence and an active browser lease, local UI acceptance remains blocked. Do not create a
receipt by hand or treat a hosted diagnostic as a substitute.

## Required browser inventory

`web/e2e/acceptance-inventory.json` is the fixed 24-scenario inventory. It covers first-visit setup
and clear/reload behavior, search ranking/typeahead/pagination/deep links, chapter browse/filter and
sidebar interactions, code descriptions/related entries/previews/anatomy, downloadable and imported
catalogs with cross-references, accessible graph navigation/expansion, and mobile layout/navigation.
The local reporter requires every listed scenario to complete exactly once and pass with no skipped,
retried, or incomplete case. Screenshot generation remains an optional visual artifact task and is
not included in the acceptance inventory.

## Former checks and current coverage

| Area | Previous checks | Required local UI coverage now |
|---|---|---|
| Setup | Seven tests included synthetic progress, IndexedDB inspection, network failure/retry, checksum corruption, quota override, release spoofing, and About/clear data. | Two visible workflows: first visit through setup steps to search; reload, About/version/licensing, clear data, and setup again. The four synthetic failure/update cases are documented below as unaccepted. |
| Search | Six scenarios, including a server status assertion on an unknown path. | Same ranking, suggestion, typo, submit, pagination, and deep-link actions; unknown paths assert the rendered “Page not found” screen rather than the HTTP response. |
| Browse | Four desktop chapter/sidebar/filter scenarios. | Same four visible workflows; normal locator scrolling replaces script-driven scrolling. Offline browse is driven by browser connectivity state and asserted through visible entries. |
| Code | Four descriptions, previews, related-code, and anatomy scenarios. | Same four flows; anatomy behavior is asserted through its visible caption, not SVG classes or data attributes. |
| Catalogs | Three download/cross-reference/import scenarios plus request-count observation. | Same three visible flows; downloads are confirmed by the Catalogs page, imported ICD-O-4 uses the visible file picker, and WHO links are followed in the UI. The shipped catalog payload is tracked by the candidate receipt. |
| Graph | Three tests inspected SVG edge/node classes, internal keys, and rendered node counts. | Three scenarios use accessible graph labels and links, visible legend text, keyboard activation, navigation, and the visible “Show more” control. The rendered presence of each individual SVG edge type is not independently asserted. |
| Mobile | Two scenarios used `page.evaluate` to read document scroll width. | Two scenarios cover search/code and chapter navigation; visible main-content bounds are compared with the device viewport using Playwright geometry. |
| Cross-cutting browser diagnostics | A fixture failed tests on browser console errors, page exceptions, and CSP violation messages. | Those side-channel assertions were removed to keep acceptance assertions on the visible UI. Console/CSP absence is not certified by the required browser inventory. |

| Former browser check | Current status |
|---|---|
| Setup progress forced by delayed shard routes and progress captured through injected script | Removed. UI setup steps and successful arrival at search are asserted; synthetic delay and progress sampling were not user actions. |
| IndexedDB shard/meta/index inspection | Removed. Search UI readiness and the visible About/version screen are used instead. Storage internals are not acceptance evidence. |
| Failed shard, retry/resume, and reuse-count assertions via route interception/request observation | Unaccepted. The app has no user-visible network-failure control, so no failure is injected. |
| Corrupted shard and checksum error via route mutation | Unaccepted. Static asset corruption cannot be produced through the product UI. |
| Browser quota override through DevTools CDP | Unaccepted. The UI has no storage quota control. |
| New dataset update via a mocked manifest | Unaccepted. A real release transition needs a second exact image/catalog receipt and a retained browser profile across candidate rollout; no manifest is fabricated. |
| Search, browse, code, catalog and mobile flows | Retained as visible UI actions/assertions. Catalog install, import and cross-reference behavior use the product's normal controls and bundled revisions. |
| Graph hierarchy/edge/node counts and data-key assertions | Replaced by accessible graph labels, visible edge-style legend, rendered code links, keyboard activation and the visible “Show more” control. No hidden graph implementation state is inspected. |
| Mobile scroll-width read through `page.evaluate` | Replaced by Playwright's visible main-content bounds against the configured device viewport. |

The hosted CI jobs run the same browser-visible scenarios as **hosted UI diagnostics** against the
built static site and container. They remain distinct from local acceptance: their output does not
attest the retained Kubernetes image, local TLS, catalog receipt, restart, or shared browser lease.
The container diagnostic remains inside the existing image job, which still gates publication.

Historical hosted checks and any prior 29-browser result remain historical only. No local candidate
URL, image, lease, restart, or browser result is recorded until the shared platform provides and
validates the actual runtime receipt.

## Delivery history

This source continues from `c5f705541e30b544428962280ac2a0213f252a10`, the exact open PR #6 head
carrying the estate static-web-server runtime pin. Preserve that commit and its three historical
hosted checks; this issue adds harness/docs scope without changing the Docker runtime pin or
application/catalog behavior. Any later issue-closing PR requires exact-final-head local full-UI
acceptance and independent review, must say `Closes #7`, and must identify the existing PR #6 and
the preserved runtime-pin scope. No push, PR, merge, image publication, or settings change is
authorized as part of this local source task.
