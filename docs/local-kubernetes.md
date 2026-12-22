# Local Kubernetes and full-UI acceptance

Icdex is intended to use its production-shaped, stateless static-web-server image in the retained
shared Kubernetes lanes. The platform owner controls cluster, namespaces, ingress, TLS, image build
and deployment, and browser leases. Icdex owns no cluster, namespace, app server, Compose stack, or
application volume.

## Planned lanes

| Namespace | Planned origin | Intended use |
|---|---|---|
| `icdex-manual` | `https://icdex.localhost:18443` | Owner's persistent browser profile and manual testing |
| `icdex-ui` | `https://icdex-ui.localhost:18443` | Exact-image full-UI candidate acceptance |
| `icdex-dev-override` | No origin admitted | Reserved for a separately admitted isolated source override |

These names and origins describe the intended contract. The shared platform has not admitted either
Icdex lane, ingress, TLS endpoint, or an Icdex producer. Do not treat the planned URLs as available.
Public WHO and IARC destinations, including `icd.who.int` and
`tumourclassification.iarc.who.int`, are outside the local loopback browser contract. Acceptance may
verify visible link destinations and local WHO cross-references; it does not navigate to external
sites or claim public DNS, TLS, or egress coverage.

## Commands

```sh
make build                         # source build and generated static site; not acceptance
make test-rust                     # supplementary Rust unit/ranking checks
make e2e-list                      # list the required inventory; no browser or server starts
make local-ui-test                 # guarded exact-image UI run; currently blocked on platform evidence
cd web && npm run test:e2e:screenshots  # optional diagnostic against a running 127.0.0.1:4173 preview
```

`make test-e2e`, `make local-ui-test`, and `cd web && npm run test:e2e` explicitly select local
acceptance regardless of inherited `E2E_MODE`. They never start or stop the retained app, cluster,
namespace, or storage. The runner currently stops before Playwright because the shared platform has
no admitted Icdex runtime-evidence producer or agreed consumer interface. A hosted diagnostic,
source listing, screenshot, Rust test, or hand-authored receipt cannot satisfy that gate.

Install dependencies before requesting a browser lease: `cd web && npm ci`, then install the
Playwright-managed Chromium browser: `cd web && npx playwright install chromium`. The platform owner
must approve that local Chromium for the exact-candidate lane and admit its egress policy. The
owner-managed local CA must be trusted by Chromium with ordinary TLS certificate verification
enabled. These browser, trust, and egress prerequisites are still pending; the source does not
configure or attest them. After `make build`, start the preview with `make serve` before screenshot
diagnostics at `http://127.0.0.1:4173`; they store browser artifacts and temporary files under the
owner-only directory printed by the command in `~/.local/share/icd-search/ui-runs/`. Screenshot
output is not browser-pass evidence.

## Required platform evidence contract

The previous version-1 receipt example and checks for matching config digest strings are not an
accepted contract and have been removed. The native consumer described below fails closed unless the finite Home allocation is
corroborated by actual lease and native metadata. The shared owner and acceptance reviewer must align the producer
interface before the consumer can read runtime evidence; the current child schema and owner bindings are documented below.

The agreed producer must supply freshly verified, invocation-bound evidence at both preflight and
completion. At minimum, it must bind:

- The exact source commit/tree and immutable source/build archive, including generated `dist/` and
  `docker/sws.toml` identity, to the OCI reference, manifest, and config chain.
- The serving Pod's actual raw `imageID` and the identity kind returned by the runtime, resolved to
  the exact loaded manifest/config chain. Do not assume `imageID` is always a config digest.
- Ready workload identity, render identity, service/endpoints, ingress and visible origin, packaged
  ICD/catalog identities, and explicit no-override state.
- Fresh observation times at both run boundaries, with the same candidate and lane lock held between
  them. Deployment and any override must serialize under that same lane lease.
- One invocation-bound host/lane lease identity, acquisition time and deadline. Evidence must prove
  the current process start identity and actual lock ownership, not only an inherited environment
  flag or a live PID. The same lease and owner-only file custody must be verified before and after.

The consumer is being repaired to require a canonical, non-symlink private path walk; securely
opened bytes must be the same bytes parsed and hashed; evidence ownership, type, mode, and identity
must be rechecked at completion. Browser temporary files, traces, output, and results belong inside
the private per-run directory. The runner prepares to execute a reviewed immutable source archive
with controlled Git configuration, explicit untracked-file checks, and rejection of
assume-unchanged/skip-worktree index entries. These source-side checks cannot replace the missing
platform attestations, and no browser run can start before the producer adapter is admitted.

Until the producer and lane are admitted, do not construct receipts by hand, run `kubectl`, or treat
source-side state as deployment proof. No live Icdex receipt, lease, runtime endpoint, or browser
result is recorded by this source repair.

## Required browser inventory

`web/e2e/acceptance-inventory.json` fixes 24 required desktop/mobile scenarios. They cover visible
setup and clear/reload workflows, search and navigation, chapter browsing, code pages and previews,
catalog install/import and local cross-references, graph navigation and expansion, and mobile
navigation/layout. The local reporter requires each case exactly once, passed with no retry, skip,
or incomplete result. The screenshot project is excluded from these 24 cases.

## Former checks and current coverage

| Area | Current UI assertions and limits |
|---|---|
| Setup | Two visible workflows cover first visit through setup labels to search, then reload, About/version/licensing, clear data, and setup again. Individual download transitions and progress values are unverified. |
| Search | Ranking, suggestions, typo search, submission, pagination, deep links, and the rendered unknown-route page are asserted. HTTP status and request counts are not. |
| Browse | The required desktop workflows use rendered chapter/filter controls; offline browse is exercised through browser connectivity and visible results. |
| Code | Definitions, related entries, and previews use visible text and controls. The anatomy figure's caption and accessible image label name the intended region; actual rendered highlight geometry/color is not independently verified. |
| Catalogs | Installs and imports use normal UI controls, followed by visible local search and cross-reference outcomes. WHO/IARC external links are checked as visible hrefs; external navigation is unaccepted. |
| Graph | Accessible labels and links, visible legend, navigation, keyboard `E` expansion of a focused neighbor, and pagination through the visible More control are asserted. No hidden SVG state or individual edge rendering is inspected. |
| Mobile | Main content plus the opened chapter panel, filter, checkbox and its label, and matching link have horizontal-bound and viewport-intersection checks. The scenario uses the checkbox, verifies its rendered results, follows the chapter link to its heading, and confirms the panel collapses. Whole-document horizontal scrolling remains unaccepted. |
| Cross-cutting | Console/CSP absence, IndexedDB state, HTTP status, catalog request counts, and backend/network payloads are not acceptance assertions. |

The following remain unaccepted because the product has no corresponding user-visible control or
because the required evidence is not yet available:

- Synthetic setup delays/progress capture, interrupted shard retry/resume/reuse, corrupt checksum
  errors, forced quota behavior, and manifest-spoofed updates.
- IndexedDB integrity and persistence across browser quit/reopen or a same-node workload restart.
  Reload and visible About/search behavior do not establish those outcomes.
- A real second image with a different ICD dataset identity, profile retention across that rollout,
  the visible update prompt, and update/recovery behavior.
- Rendered anatomy highlight accuracy, whole-document mobile overflow, individual graph edge kinds,
  and external WHO/IARC site navigation.
- Public egress, DNS/TLS, browser console/CSP absence, and infrastructure health probes as user-facing
  acceptance results.

## Hosted diagnostics and delivery history

The hosted CI jobs remain UI diagnostics against the built site and container. Their outputs do not
attest either retained lane, local TLS, image/catalog provenance, a browser lease, restart/profile
persistence, or a release transition. The site job keeps the existing `Build site and e2e` check name
and uploads its HTML report from `web/playwright-report` alongside traces under
`web/test-results/hosted-diagnostics`.

This source continues from `c5f705541e30b544428962280ac2a0213f252a10`, the runtime-pin parent for open
PR #6. Preserve the static-web-server digest and shipped catalog revisions. Any eventual issue-closing
PR needs a reviewed immutable final candidate and exact-candidate full-UI, restart/profile, and
second-image evidence; it must say `Closes #7` and identify the preserved PR #6 runtime-pin scope.
No issue closure or PR is claimed by this source repair.

## Item 6 native admission source contract (current child)

The former unconditional producer stub has been replaced by an app-specific native consumer.
This section supersedes historical statements below that every execution unconditionally refuses.
No live allocation is claimed. Normal execution still refuses before product actions unless Home
provides every binding and the actual native observations match. Browser-free listing never reads
an allocation or contacts Kubernetes.

Home supplies a finite mode-0600 `ui-allocation.json` under the current account's canonical
`~/.local/share/icd-search/` directory. The exact TypeScript input schema is `AppAllocation` in
`web/scripts/native-runtime-admission.ts`. It is expected input, not a receipt. Its SHA-256 must occur in the actual canonical
`selfhosted-k8s/state/host-heavy.json` lease as `icdex_allocation_sha256`; matching JSON alone is insufficient.
The existing active v2 lease's invocation, browser kind, exact UI lane, PID/start, deadline, scope,
host lock and lane lock must match. The consumer checks its actual cgroup membership, the owner
process start, `/proc/<pid>/fd` inode/device and `fdinfo` kernel FLOCK ownership. The actual shared
lease writer has not been changed here; Home must explicitly supply that app-specific descriptor
hash binding under a finite allocation before this consumer can open.

No resource name or UID is inferred from a deployment naming convention. Home must bind namespace,
serving Pod, Service, Endpoints and Ingress names/UIDs; exact container reference plus raw runtime
imageID; source commit/tree/archive, render and catalog hashes; explicit no-override; and empty app
PVC inventory (both apps are stateless on the server). The serving Pod must carry the corresponding
`item6.source-commit`, `item6.source-tree`, `item6.source-archive-sha256`, `item6.render-sha256`,
`item6.catalog-sha256` and `item6.override-active` annotations. These are Home allocation bindings;
this repository never writes them or deploys a workload. Home remains responsible for verified OCI
manifest/config provenance when issuing the expected raw imageID; the consumer compares that raw
identity exactly and does not infer its kind from the digest spelling.

The only Kubernetes commands are bounded read-only metadata reads with the explicit canonical
`~/.local/share/selfhosted-k8s/kubeconfig` and `--context kind-selfhosted-dev`. Redacted `config view`
is checked first for the exact loopback API, normal TLS and absence of credential plugins, before
resource reads. There are no Secret reads, exec, logs, HTTP/API data fixtures, writes, restarts,
image builds, or cluster lifecycle commands. A Home-pinned absolute kubectl executable/hash is
required; inherited kubeconfig, context, PATH, proxy or TLS overrides are not used by the observer.

The allocation also binds an exclusive mode-0700 synthetic profile under
`~/.local/share/icd-search/ui-profiles/`, its UID/device/inode, approved canonical Chrome binary/hash,
trusted-CA file/hash, and private invocation artifact/temp directories. The profile must be
precreated by Home and never points at the manual profile. Fixtures use that persistent profile,
pin the approved executable, keep `ignoreHTTPSErrors: false`, and direct Chrome temporary files to
the allocation's private temp directory. No profile storage is read, seeded or cleared by admission.
The observed descriptor is compared across browser actions and finalization.

Lifecycle inputs require a Home restart allocation ID, `baseline` or `restart-verified` phase,
previous Pod UID for the latter, and unchanged retained profile device/inode. Missing or inconsistent
lifecycle inputs refuse before launch. Admission performs no restart. A baseline descriptor does
not prove persistence; the actual owner-controlled restart and same-profile visible UI verification
remain mandatory. No fabricated descriptor, synthetic unit test or listing is a live receipt.

### Shared profile, first visits and the retained-profile cases

All local cases run in one retained synthetic profile, but each of the 24 required cases is written for a
first visit. Without a reset, the dataset stored by the first case hides setup from `first visit completes
visible dataset setup`, and the catalogs left by `catalogs.spec.ts` switch search to its combined view of four
results per source. Before each required case the fixture therefore uses the app's visible **Clear local
data** control and waits for setup to appear. It never touches browser storage directly.

Two further cases check that the profile itself survives. They are listed in
`web/e2e/lifecycle-inventory.json` and are additional to the fixed 24:

| Phase | Case | Order |
|---|---|---|
| `baseline` | `retained-seed` stores the ICD-11 dataset and the ICF catalog through the UI | After the 24 cases |
| `restart-verified` | `retained-reopen` opens both without setup, checks that About shows an earlier save time, then searches both offline | Before the 24 cases; if it fails, no later case clears the profile |

A baseline run always ends as a non-pass, with `Home restart/profile allocation has not been verified` as its
only error. Each restart check needs a new baseline first, because the repeated 24 cases clear the profile. The
second-image rollout is not covered by either phase and remains unaccepted.
