// Turns the committed extractor output (data/icd11-mms-*/) into the static files the
// site serves: content-hashed shards, precompressed siblings and manifest.json.
// FAST=1 uses cheaper brotli settings (development only).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const srcDir = resolve(root, 'data/icd11-mms-2026-01');
const outDir = resolve(root, 'web/public/data');
const quality = process.env.FAST ? 5 : 11;

const meta = JSON.parse(readFileSync(join(srcDir, 'dataset.json'), 'utf8'));
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const sha = (b) => createHash('sha256').update(b).digest('hex');
function publish(file, body) {
  const br = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } });
  const gz = gzipSync(body, { level: 9 });
  writeFileSync(join(outDir, file), body);
  writeFileSync(join(outDir, `${file}.br`), br);
  writeFileSync(join(outDir, `${file}.gz`), gz);
  return { file, bytes: body.length, br: br.length, gz: gz.length };
}

const shards = meta.shards.map((shard) => {
  const body = readFileSync(join(srcDir, shard.name));
  if (sha(body) !== shard.sha256) throw new Error(`${shard.name}: sha256 differs from dataset.json; re-run the extractor`);
  const file = shard.name.replace(/\.ndjson$/, `.${shard.sha256.slice(0, 10)}.ndjson`);
  return { ...publish(file, body), sha256: shard.sha256, lines: shard.lines };
});

const datasetId = sha(shards.map((s) => s.sha256).join('\n'));
const sum = (k) => shards.reduce((a, s) => a + s[k], 0);
const manifest = {
  schema: meta.schema,
  datasetId,
  release: meta.releaseId,
  releaseDate: meta.releaseDate,
  language: meta.language,
  linearization: meta.linearization,
  entities: meta.entities,
  // 1 record = 1 WHO entity; its URI is uriBase + '/' + id (WHO licence 1.2.3: code, title and URI travel together).
  uriBase: `http://id.who.int/icd/release/11/${meta.releaseId}/mms`,
  browserBase: `https://icd.who.int/browse/${meta.releaseId}/mms/${meta.language}`,
  source: meta.source,
  license: {
    name: 'CC BY-ND 3.0 IGO',
    url: 'https://creativecommons.org/licenses/by-nd/3.0/igo/',
    terms: 'https://icd.who.int/en/docs/icd11-license.pdf',
  },
  index: { strategy: 'browser', format: 1 },
  totals: { bytes: sum('bytes'), br: sum('br'), gz: sum('gz'), shards: shards.length },
  shards,
};
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`data: ${shards.length} shards, ${manifest.totals.bytes} bytes raw, ${manifest.totals.br} br, ${manifest.totals.gz} gz, dataset ${datasetId.slice(0, 12)}`);


const catalogDir = resolve(root, 'data/catalogs');
const catalogIndex = JSON.parse(readFileSync(join(catalogDir, 'catalogs.json'), 'utf8'));
const catalogPacks = catalogIndex.map((catalog) => {
  if (!['icf', 'medicines', 'ichi'].includes(catalog.id)) throw new Error('Unsupported downloadable catalog');
  if (catalog.icdRelease !== manifest.release) throw new Error(`${catalog.id}: regenerate links for ICD-11 ${manifest.release}`);
  const body = readFileSync(join(catalogDir, `${catalog.id}.ndjson`));
  if (sha(body) !== catalog.sha256) throw new Error(`${catalog.id}: checksum differs from catalogs.json`);
  const file = `${catalog.id}.${catalog.sha256.slice(0, 10)}.ndjson`;
  return { ...catalog, ...publish(file, body) };
});
console.log(`catalogs: ${catalogPacks.map((catalog) => `${catalog.id} ${catalog.br} br`).join(', ')}`);

// Optional: ICDO_ZIP=/absolute/path/to/icd-o-4_16_july_2026.zip adds IARC's unmodified ICD-O-4 release to this build.
// CI does this for the published image: docs/DEPLOY.md. IARC's terms apply to a public copy: docs/LICENSING.md.
if (process.env.ICDO_ZIP) {
  const release = { id: 'icdo', release: '4th edition, 16 July 2026', entries: 2865, sha256: '395cfef9d039bd2978efefa79f086ba20eb51a4f1ea14fa0b69a44a2943d25d2' };
  const body = readFileSync(process.env.ICDO_ZIP);
  if (sha(body) !== release.sha256) throw new Error('ICDO_ZIP: checksum differs from the ICD-O-4 release of 16 July 2026');
  const file = `icdo.${release.sha256.slice(0, 10)}.zip`;
  writeFileSync(join(outDir, file), body);
  catalogPacks.push({ ...release, file, bytes: body.length });
  console.log(`catalogs: icdo ${body.length} bytes from ICDO_ZIP`);
}
writeFileSync(join(outDir, 'catalogs.json'), JSON.stringify({ schema: 1, catalogs: catalogPacks }, null, 2) + '\n');
