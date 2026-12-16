# One command from the committed extractor output to a deployable site:   make build
# (needs: Rust stable + wasm32-unknown-unknown target, wasm-bindgen-cli at the Cargo.lock version, Node >= 22)

.PHONY: build test test-rust test-e2e local-ui-test e2e-list image serve clean

build:                ## Rust -> WASM, dataset shards + manifest, site, br/gz precompression, image config -> ./dist
	cd web && npm ci && npm run build

test: test-rust test-e2e

test-rust:            ## engine unit + ranking tests (real dataset)
	cargo test --locked -p icd-search

test-e2e: local-ui-test ## Guarded exact-candidate full-UI acceptance after shared lane admission

local-ui-test:        ## Guarded browser acceptance; requires the admitted shared evidence producer and lease
	cd web && E2E_MODE=local-acceptance npm run test:e2e

e2e-list:             ## List the required browser scenario inventory without launching a browser
	cd web && npm run test:e2e:list

image: build          ## runtime image from ./dist
	docker build -f docker/Dockerfile -t icd-search .

serve:                ## ./dist with the production headers on http://127.0.0.1:4173
	cd web && npm run serve

clean:
	rm -rf dist docker/sws.toml web/public/data web/public/wasm web/src/wasm target
