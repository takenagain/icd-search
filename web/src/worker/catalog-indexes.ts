import { catalogIds, type CatalogDocument, type CatalogId, type CatalogReference, type CatalogVersion } from '../catalogs';
import type { Brief, Detail, SearchResponse, Suggestion } from '../types';
import { IcdEngine } from '../wasm/icd_search.js';
import type { CatalogBlock, Db, StoredCatalog } from './db';

class CatalogIndex {
  private readonly engine = new IcdEngine();
  private readonly documents = new Map<string, CatalogDocument>();
  readonly byIcdCode = new Map<string, CatalogReference[]>();

  readonly sha256: string;
  readonly icdRelease?: string;

  constructor(data: StoredCatalog) {
    this.sha256 = data.sha256;
    this.icdRelease = data.icdRelease;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data.bytes);
      for (const line of text.split('\n')) {
        if (!line) continue;
        const doc = JSON.parse(line) as CatalogDocument;
        if (!doc.key || !doc.t || this.documents.has(doc.key)) throw new Error('Invalid catalog entry or duplicate key.');
        this.documents.set(doc.key, doc);
        for (const code of doc.icd ?? []) {
          const refs = this.byIcdCode.get(code) ?? [];
          refs.push({ catalog: data.id, key: doc.key, code: doc.c, title: doc.t });
          this.byIcdCode.set(code, refs);
        }
      }
      if (this.documents.size !== data.entries) throw new Error('Catalog entry count did not match its manifest.');
      this.engine.add_shard(data.bytes);
      this.engine.build_index(data.sha256);
    } catch (error) {
      this.engine.free();
      throw error;
    }
  }

  search(query: string, page: number, limit: number): SearchResponse {
    return JSON.parse(this.engine.search(query, page, limit));
  }

  suggest(query: string, limit: number): Suggestion[] {
    return JSON.parse(this.engine.suggest(query, limit));
  }

  detail(key: string, icd: IcdEngine, release?: string): CatalogDetail | null {
    const doc = this.documents.get(key);
    const json = doc && this.engine.detail(key);
    if (!doc || !json) return null;
    const codes = release && this.icdRelease === release ? doc.icd ?? [] : [];
    const related = codes.flatMap((code) => {
      const item = icd.brief(code);
      return item ? [JSON.parse(item) as Brief] : [];
    });
    return { entry: JSON.parse(json), uri: doc.uri, fields: doc.fields ?? [], related };
  }

  free() {
    this.engine.free();
  }
}

export interface CatalogDetail {
  entry: Detail;
  uri?: string;
  fields: { label: string; text: string }[];
  related: Brief[];
}

export class CatalogIndexes {
  private readonly current = new Map<CatalogId, CatalogIndex>();

  async versions(store: Db): Promise<CatalogVersion[]> {
    const installed = await Promise.all(catalogIds.map((id) => store.getCatalogVersion(id)));
    return installed.flatMap((row) => row ? [{ id: row.id, release: row.release, entries: row.entries, automatic: row.automatic }] : []);
  }

  private async index(store: Db, id: CatalogId) {
    const existing = this.current.get(id);
    const version = await store.getCatalogVersion(id);
    if (existing && existing.sha256 === version?.sha256 && existing.icdRelease === version.icdRelease) return existing;
    const data = version && await store.getCatalog(id);
    if (!data) {
      existing?.free();
      this.current.delete(id);
      return null;
    }
    const index = new CatalogIndex(data);
    existing?.free();
    this.current.set(id, index);
    return index;
  }

  /** Store and index a catalog. `automatic` never replaces a stored copy or undoes a removal: it returns the reason. */
  async put(store: Db, data: StoredCatalog, automatic = false): Promise<CatalogBlock | null> {
    const next = new CatalogIndex(data);
    let block: CatalogBlock | null;
    try {
      block = await store.putCatalog(data, automatic);
    } catch (error) {
      next.free();
      throw error;
    }
    if (block) {
      next.free();
      return block;
    }
    this.current.get(data.id)?.free();
    this.current.set(data.id, next);
    return null;
  }

  async remove(store: Db, id: CatalogId) {
    await store.deleteCatalog(id);
    this.current.get(id)?.free();
    this.current.delete(id);
  }

  async search(store: Db, id: CatalogId, query: string, page: number, limit: number) {
    return (await this.index(store, id))?.search(query, page, limit) ?? null;
  }

  async suggest(store: Db, ids: CatalogId[], query: string, limit: number) {
    const lists = await Promise.all(ids.map(async (id) =>
      (await this.index(store, id))?.suggest(query, limit).map((item) => ({ ...item, catalog: id })) ?? [],
    ));
    return lists.flat();
  }

  async detail(store: Db, id: CatalogId, key: string, icd: IcdEngine, release?: string) {
    return (await this.index(store, id))?.detail(key, icd, release) ?? null;
  }

  async related(store: Db, code: string, release?: string) {
    if (!code || !release) return [];
    const installed = await this.versions(store);
    const lists = await Promise.all(installed.filter(({ id }) => id !== 'icdo').map(async ({ id }) => {
      const index = await this.index(store, id);
      return index?.icdRelease === release ? index.byIcdCode.get(code) ?? [] : [];
    }));
    return lists.flat();
  }

  clear() {
    for (const index of this.current.values()) index.free();
    this.current.clear();
  }
}
