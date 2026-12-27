// Adds IARC's unmodified ICD-O-4 release to the finished site in dist/, if ICDO_ZIP names the file. Without it, the build
// has no copy. CI runs this only for the published image: docs/DEPLOY.md. IARC's terms apply: docs/LICENSING.md.
// usage: ICDO_ZIP=/absolute/path/to/icd-o-4_16_july_2026.zip node scripts/add-icdo.mjs   (part of `npm run build`)
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const release = { id: 'icdo', release: '4th edition, 16 July 2026', entries: 2865, sha256: '395cfef9d039bd2978efefa79f086ba20eb51a4f1ea14fa0b69a44a2943d25d2' };

if (process.env.ICDO_ZIP) {
  const dataDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/data');
  const body = readFileSync(process.env.ICDO_ZIP);
  if (createHash('sha256').update(body).digest('hex') !== release.sha256) {
    throw new Error('ICDO_ZIP: checksum differs from the ICD-O-4 release of 16 July 2026');
  }
  const file = `icdo.${release.sha256.slice(0, 10)}.zip`;
  writeFileSync(join(dataDir, file), body);

  const index = join(dataDir, 'catalogs.json');
  const manifest = JSON.parse(readFileSync(index, 'utf8'));
  manifest.catalogs = [...manifest.catalogs.filter((catalog) => catalog.id !== release.id), { ...release, file, bytes: body.length }];
  const json = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(index, json);
  writeFileSync(`${index}.br`, brotliCompressSync(json));
  writeFileSync(`${index}.gz`, gzipSync(json, { level: 9 }));
  console.log(`catalogs: icdo ${body.length} bytes from ICDO_ZIP`);
}
