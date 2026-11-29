import { unzipSync, zipSync } from 'fflate';
import readXlsxFile, { type SheetData } from 'read-excel-file/universal';
import type { CatalogDocument } from '../catalogs';

const WORKBOOK = 'ICD-O-4.xlsx';
const IMPORT_LIMIT = 4 * 1024 * 1024;
const EXPANDED_LIMIT = 16 * 1024 * 1024;

function unpack(bytes: Uint8Array, select: (name: string) => boolean) {
  let total = 0;
  let files = 0;
  return unzipSync(bytes, {
    filter(file) {
      total += file.originalSize;
      files++;
      if (total > EXPANDED_LIMIT || files > 100) throw new Error('The import contains too much data.');
      return select(file.name);
    },
  });
}

function workbookRows(sheet: string, rows: SheetData): CatalogDocument[] {
  const [heading, columns, ...data] = rows;
  const term = columns?.indexOf('Term');
  const level = columns?.indexOf('Level');
  if (!heading?.[0] || columns?.[0] !== 'ICDO4' || term < 0 || level < 0 || data.length > 8000) {
    throw new Error(`The ${sheet} worksheet does not match the IARC ICD-O-4 workbook.`);
  }
  const root: CatalogDocument = { id: sheet, key: sheet, k: 'chapter', t: sheet, kids: [] };
  const byCode = new Map<string, CatalogDocument>();
  for (const row of data) {
    const code = String(row[0] ?? '').trim();
    const title = String(row[term] ?? '').trim();
    if (!code || !title || code.length > 32 || title.length > 2048) continue;
    const key = `${sheet.toLowerCase()}-${code}`;
    const document = byCode.get(code) ?? { id: key, key, c: code, t: title, pa: root.id, ix: [], fields: [] };
    if (row[level] === 'Preferred' && document.t !== title) {
      document.ix?.push(document.t);
      document.t = title;
    } else if (document.t !== title && !document.ix?.includes(title)) {
      document.ix?.push(title);
    }
    for (const label of ['Note', 'See also', 'See note', 'Includes', 'Excludes', 'Other text']) {
      const index = columns.indexOf(label);
      const text = index < 0 ? '' : String(row[index] ?? '').trim();
      if (text && !document.fields?.some((item) => item.label === label && item.text === text)) {
        document.fields?.push({ label, text });
      }
    }
    byCode.set(code, document);
  }
  if (!byCode.size) throw new Error(`The ${sheet} worksheet contains no codes.`);
  root.kids = [...byCode.values()].map((doc) => doc.id);
  return [root, ...byCode.values()];
}

export async function importOncology(file: File): Promise<{ bytes: Uint8Array; entries: number }> {
  if (file.size > IMPORT_LIMIT) throw new Error('Select an IARC ZIP or XLSX file under 4 MB.');
  const input = new Uint8Array(await file.arrayBuffer());
  const book = file.name.toLowerCase().endsWith('.zip')
    ? unpack(input, (name) => name === WORKBOOK)[WORKBOOK]
    : input;
  if (!book) throw new Error(`The IARC archive must contain ${WORKBOOK}.`);
  // Work in the existing application worker. Stored ZIP entries avoid the spreadsheet
  // reader's extra decompression workers, which need blob URLs that the site's CSP disallows.
  const xml = unpack(book, (name) => name.endsWith('.xml') || name.endsWith('.xml.rels') || name.endsWith('.rels'));
  const sheets = await readXlsxFile(zipSync(xml, { level: 0 }));
  const entries = ['Morphology', 'Topography'].flatMap((name) => {
    const sheet = sheets.find((item) => item.sheet === name);
    if (!sheet) throw new Error(`The IARC workbook must contain the ${name} worksheet.`);
    return workbookRows(name, sheet.data);
  });
  const bytes = new TextEncoder().encode(entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
  return { bytes, entries: entries.length };
}
