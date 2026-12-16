# Icdex

Icdex lets you search WHO ICD-11 MMS and related reference catalogs in your browser. The server serves static files.
On the first visit, your browser downloads the ICD-11 dataset, verifies its checksums, stores it in IndexedDB and builds
the search index on your device. Once the app is open, search and browsing work offline with the data you've downloaded.
[Open Icdex](https://icd.francoisvw.com)

![ICD-11 chapter browser expanded to Asthma alongside the code details](docs/screenshots/chapter-browser.png)

## ICD-11 search and browsing

* **Search** by code or text, with typeahead, typo tolerance, highlighted matches and ten results per page. A Rust
  search engine runs in a Web Worker using WebAssembly. It ranks exact code matches first and uses BM25F for text.
* **Browse chapters** in the folder sidebar. Expand chapters and blocks, filter by title or code, or toggle **Folders only**
  to hide individual entries. On desktop, drag the sidebar's edge or use the arrow keys on its resize handle.
  Collapse the sidebar to free the full page width, or use **Browse ICD-11** to open the panel on a phone.
* **Open a code** to see the original WHO text, related codes, hover and keyboard previews, and an anatomy diagram where
  available. Each code links to the WHO browser.
* **Explore the graph** by selecting a node to re-centre it or expanding related codes in place. Search, code and graph
  pages have shareable URLs.
* **Manage local data** from About, which shows the dataset version and lets you clear stored data.

## Reference catalogs

Open **Catalogs** and download the datasets you want. Search across ICD-11 and your installed catalogs or filter results
by source.

| Catalog | What you can search |
|---|---|
| **ICF** | Body functions, activities, participation and environmental factors |
| **WHO Essential Medicines List** | Generic medicines, formulations and WHO-listed indications |
| **ICHI** | Diagnostic, surgical, rehabilitation and public health interventions from a dated WHO maintenance snapshot |
| **ICD-O-4** | Tumour morphology and topography codes and terms |

For **ICD-O-4**, follow **Download from IARC** in Catalogs, then select the downloaded ZIP or XLSX with **Import ICD-O-4
file**. IARC serves the file. Icdex reads and stores it on your device.

ICF and ICHI entries link to ICD-11 where they share a published WHO Foundation identifier. Medicine entries link to
ICD-11 codes listed as indications by WHO. Where these links exist, ICD-11 code pages also link back to the installed
catalog entries.

![Reference Catalogs page showing downloadable datasets and the ICD-O-4 import](docs/screenshots/catalogs.png)

See the [home page with the sidebar collapsed](docs/screenshots/home-sidebar-collapsed.png), [ICD-11 search](docs/screenshots/results.png),
[catalog cross-reference](docs/screenshots/catalog-cross-reference.png), [graph](docs/screenshots/graph.png),
[anatomy](docs/screenshots/code-anatomy.png) and [mobile dark mode](docs/screenshots/mobile-results-dark.png) screenshots,
or browse the [full gallery](docs/screenshots).

## Build and browser acceptance

Prerequisites: Rust stable with the `wasm32-unknown-unknown` target, `wasm-bindgen-cli` at the version in `Cargo.lock`
(`cargo install wasm-bindgen-cli --version <that version> --locked`), Node ≥ 22.

Install web tooling once with `cd web && npm ci`; install the managed Chromium browser before the first leased UI run with
`cd web && npx playwright install chromium`.

```sh
make build        # everything, from the committed dataset in data/ → ./dist  (≈ 20 s)
make test-rust    # Rust unit and ranking checks (real dataset)
make e2e-list      # list the required full-UI browser scenarios without launching a browser
make local-ui-test # guarded exact-image acceptance; currently blocked on the shared evidence producer
make test          # Rust checks plus guarded local full-UI acceptance
make serve         # optional source preview at http://127.0.0.1:4173; not acceptance
cd web && npm run test:e2e:screenshots # optional private visual diagnostics against the running preview
make image        # runtime image, see docs/DEPLOY.md
```

The intended manual and candidate origins are `https://icdex.localhost:18443` and
`https://icdex-ui.localhost:18443`; neither Icdex lane is currently admitted by the shared platform.
Local acceptance is guarded and currently stops because the shared owner has not supplied an agreed
runtime-evidence producer interface. It never starts or tears down a server, container, namespace,
volume, or cluster. See [local Kubernetes and full-UI acceptance](docs/local-kubernetes.md) for the
pending platform contract, inventory, and current limits.

`make test-e2e` and `cd web && npm run test:e2e` use the same guarded local acceptance gate.
`npm run test:e2e:hosted-diagnostic` is reserved for CI's UI diagnostics against the built site and
container; these results are not local candidate acceptance. `make build` runs WASM, data and catalog
generation, typecheck, Vite, compression, and static-web-server config steps. CI keeps its existing
Rust, site-diagnostic, image-diagnostic, and publication dependencies; hosted diagnostics do not
attest the retained local image or lease.

## Layout

| Path | What |
|---|---|
| `tools/extract/` | extractor: walks the whole MMS linearization of a local WHO ICD-API container → `data/` ([README](tools/extract/README.md)) |
| `data/icd11-mms-2026-01/` | committed extractor output: `dataset.json` + 8 NDJSON shards (18 MB, 37,211 entities) |
| `crates/icd-search/` | search engine (index build, ranking, snippets, code pages' neighbour model) + `wasm.rs` bindings; tests in `tests/ranking.rs` |
| `web/` | the app (vanilla TypeScript, Vite), worker, e2e tests, build scripts |
| `tools/anatomy/` | generator of the CC0 body diagrams ([docs/ANATOMY.md](docs/ANATOMY.md)) |
| `docker/` | runtime image and server config ([docs/DEPLOY.md](docs/DEPLOY.md)) |
| `scripts/bench-index.mjs` | measurement behind the index decision below |

## Original ICD-11 performance baseline (release 2026-01)

| | |
|---|---|
| First-visit download | **≈ 2.3 MB** over the wire with brotli (dataset 2.18 MB + app 0.11 MB: WASM 85 KB, JS 19 KB, CSS 4 KB); ≈ 3.1 MB with gzip. Raw dataset 18.0 MB |
| Stored in the browser | dataset 18.0 MB + serialized index 4.7 MB in IndexedDB |
| First-visit setup | 1.4 s on a fast desktop and a fast link; **≈ 4.7 s** with 9 Mbps / 150 ms RTT; **≈ 18 s** at 1.6 Mbps / 300 ms. Index build ≈ 0.6 s on a desktop (see below for a phone). `web/scripts/measure-setup.mjs` reproduces this |
| Later visits | no dataset download; the index loads in ≈ 35 ms; a search takes ≈ 3 ms |
| Container | 30 MB image, ≈ 20 MB RAM |

**Setup on a mid-range phone** (not measured on hardware): the network part is the numbers above. The CPU-bound parts
(verify, store, index build) take ≈ 0.7 s here; scaled 4–6× for a mid-range phone that is ≈ 3–4 s, so about 7–9 s on 4G
and about 21–23 s on a slow 4G link. Chromium's CPU throttling does not reach Web Workers, so this scaling is an estimate.

## Index: built at build time or in the browser?

Measured (`scripts/bench-index.mjs`, Node + the same WASM, Apple Silicon): building the index from the shards takes
≈ 520 ms in WASM; the serialized index is 4.70 MB raw, **2.17 MB** brotli (2.34 MB gzip), against 2.35 MB for the dataset
itself. Shipping it prebuilt would roughly double the first download to save about half a second of CPU, so the browser
**builds the index during setup and stores it in IndexedDB**; later visits load the stored index (≈ 33 ms). The index is
tied to the dataset id, so a new release rebuilds it.

## Licences

| | |
|---|---|
| Site source code | **MIT**, © 2026 takenagain ([`LICENSE`](LICENSE)) |
| ICD-11, ICF and ICHI data | © WHO, under **CC BY-ND 3.0 IGO** and the WHO classifications terms |
| Essential Medicines data | © WHO, under **CC BY 3.0 IGO** and the [eEML terms](https://list.essentialmeds.org/licencing) |
| User-imported ICD-O-4 | © IARC, under the [IARC terms](https://publications.iarc.who.int/Terms-Of-Use) |
| Anatomy diagrams | **CC0 1.0** |

[docs/LICENSING.md](docs/LICENSING.md) explains how the site complies with WHO's terms and what to watch (name,
redistribution, mappings). This site is independent and not endorsed by WHO.
