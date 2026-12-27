// IndexedDB wrapper: dataset shards, the serialised search index and a completion marker.

import type { CatalogId, CatalogVersion } from '../catalogs';

const NAME = 'icd-search';
const VERSION = 1;

export interface MetaRecord {
  datasetId: string;
  completedAt: string;
  manifest: unknown;
}

export interface StoredCatalog extends CatalogVersion {
  icdRelease?: string;
  sha256: string;
  bytes: Uint8Array;
}

export type CatalogBlock = 'present' | 'removed';

const catalogKey = (id: CatalogId) => `catalog:${id}`;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error ?? new Error('transaction aborted'));
  });
}

export class Db {
  private constructor(private db: IDBDatabase) {}

  static open(): Promise<Db> {
    return new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('shards'); // key: file name (content hashed)
        d.createObjectStore('meta'); // 'meta' -> MetaRecord (written last)
        d.createObjectStore('index'); // 'index' -> { datasetId, bytes }
      };
      r.onsuccess = () => res(new Db(r.result));
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('IndexedDB is blocked by another tab'));
    });
  }

  close() {
    this.db.close();
  }

  static async destroy(): Promise<void> {
    await new Promise<void>((res, rej) => {
      const r = indexedDB.deleteDatabase(NAME);
      r.onsuccess = () => res();
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('Close other ICD tabs, then try again.'));
    });
  }

  async getMeta(): Promise<MetaRecord | undefined> {
    return req(this.db.transaction('meta').objectStore('meta').get('meta'));
  }

  async putMeta(m: MetaRecord): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(m, 'meta');
    await done(tx);
  }

  async clearMeta(): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    tx.objectStore('meta').delete('meta');
    await done(tx);
  }

  async getCatalog(id: CatalogId): Promise<StoredCatalog | undefined> {
    return req(this.db.transaction('meta').objectStore('meta').get(catalogKey(id)));
  }

  async getCatalogVersion(id: CatalogId): Promise<Omit<StoredCatalog, 'bytes'> | undefined> {
    return req(this.db.transaction('meta').objectStore('meta').get(`${catalogKey(id)}:version`));
  }

  /** Why an automatic install must not store the catalog: a copy is present, or the user removed it. */
  async catalogBlock(id: CatalogId, table = this.db.transaction('meta').objectStore('meta')): Promise<CatalogBlock | null> {
    const [version, removed] = await Promise.all([req(table.get(`${catalogKey(id)}:version`)), req(table.get(`${catalogKey(id)}:removed`))]);
    return version ? 'present' : removed ? 'removed' : null;
  }

  /** Forget an earlier removal, because the user asked for the catalog again. */
  async clearRemoval(id: CatalogId): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    tx.objectStore('meta').delete(`${catalogKey(id)}:removed`);
    await done(tx);
  }

  /**
   * Store a catalog. With `automatic`, store it only if nothing blocks it. The check and the write share one
   * transaction, so another tab cannot import or remove a copy between them.
   */
  async putCatalog(data: StoredCatalog, automatic = false): Promise<CatalogBlock | null> {
    const tx = this.db.transaction('meta', 'readwrite');
    const table = tx.objectStore('meta');
    const block = automatic ? await this.catalogBlock(data.id, table) : null;
    if (block) return block;
    table.put(data, catalogKey(data.id));
    table.delete(`${catalogKey(data.id)}:removed`);
    const { id, release, icdRelease, entries, sha256, automatic: unrequested } = data;
    table.put({ id, release, icdRelease, entries, sha256, automatic: unrequested }, `${catalogKey(id)}:version`);
    await done(tx);
    return null;
  }

  async deleteCatalog(id: CatalogId): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    const table = tx.objectStore('meta');
    table.delete(catalogKey(id));
    table.delete(`${catalogKey(id)}:version`);
    table.put(true, `${catalogKey(id)}:removed`);
    await done(tx);
  }

  async shardKeys(): Promise<string[]> {
    return (await req(this.db.transaction('shards').objectStore('shards').getAllKeys())) as string[];
  }

  async getShard(file: string): Promise<Uint8Array | undefined> {
    const b = (await req(this.db.transaction('shards').objectStore('shards').get(file))) as ArrayBuffer | undefined;
    return b && new Uint8Array(b);
  }

  async putShard(file: string, bytes: Uint8Array): Promise<void> {
    const tx = this.db.transaction('shards', 'readwrite');
    // Copy the exact range: a view may sit on a larger buffer.
    tx.objectStore('shards').put(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), file);
    await done(tx);
  }

  async deleteShards(files: string[]): Promise<void> {
    if (!files.length) return;
    const tx = this.db.transaction('shards', 'readwrite');
    for (const f of files) tx.objectStore('shards').delete(f);
    await done(tx);
  }

  async getIndex(): Promise<{ datasetId: string; bytes: Uint8Array } | undefined> {
    const r = (await req(this.db.transaction('index').objectStore('index').get('index'))) as
      | { datasetId: string; bytes: ArrayBuffer }
      | undefined;
    return r && { datasetId: r.datasetId, bytes: new Uint8Array(r.bytes) };
  }

  async putIndex(datasetId: string, bytes: Uint8Array): Promise<void> {
    const tx = this.db.transaction('index', 'readwrite');
    tx.objectStore('index').put({ datasetId, bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }, 'index');
    await done(tx);
  }

  async clearIndex(): Promise<void> {
    const tx = this.db.transaction('index', 'readwrite');
    tx.objectStore('index').delete('index');
    await done(tx);
  }
}
