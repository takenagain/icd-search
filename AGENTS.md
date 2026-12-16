# Icdex repository guidance

## Default development and acceptance

- Use the externally managed retained local Kubernetes lanes after the shared owner admits them.
  The planned manual URL is `https://icdex.localhost:18443`; exact-candidate full-UI acceptance is
  planned for `https://icdex-ui.localhost:18443`. Do not treat either Icdex lane as admitted until
  the shared owner confirms it.
- The app is one stateless `docker/Dockerfile` image. Its ordinary bundled ICD and catalog data are
  product data; do not add application PVCs or seeded catalog fixtures.
- `make test-e2e`, `make local-ui-test`, and `npm run test:e2e` are guarded local full-UI acceptance.
  They require a clean source commit, an owner-only current image/source/catalog receipt, and an active
  per-run shared browser lease. They never start a server, container, Compose stack, namespace, or
  cluster, and they never tear down retained runtime state.
- `make e2e-list` and `npm run test:e2e:list` list the fixed required inventory without launching a
  browser. `npm run test:e2e:hosted-diagnostic` is only the hosted CI UI diagnostic; it is not local
  candidate acceptance and cannot satisfy the local receipt gate.
- Store browser output only in the owner-only per-run directory created under
  `~/.local/share/icd-search/ui-runs/`. Do not upload local traces, browser profiles, receipts,
  credentials, or lease files.

## Browser scenario rules

- Set up scenarios, perform actions, and assert results through visible controls, rendered content,
  or accessibility roles with Playwright/Chrome DevTools.
- Do not use direct HTTP/API/database access, console fetch, Playwright request fixtures, route
  mocks, injected page state, `page.evaluate`, or hidden graph/SVG internals in browser scenarios.
- Do not turn hosted builds, static listings, Rust tests, or screenshot generation into browser-pass
  evidence. CI diagnostics remain separate from the retained exact-image local lane.
- The current required scenario list is `web/e2e/acceptance-inventory.json`. The local reporter fails
  if a required case is missing, skipped, retried, incomplete, or if the total is zero.
- Known unaccepted cases and the former-to-current coverage map are maintained in
  `docs/local-kubernetes.md`. Missing UI capability must remain visible there; do not replace it
  with backend or synthetic network shortcuts.

## Runtime and scope

- Preserve the static-web-server image pin and the exact shipped catalog revisions. Runtime pin
  changes require their own issue/spec.
- Shared cluster, namespace, ingress, TLS, image build/deploy, and lease implementation belong to
  the shared platform owner. Do not edit those infrastructure workspaces from this repository task.
- Do not push, open/update a PR, merge, publish an image, or change repository settings unless a
  later explicit instruction authorizes that action.
