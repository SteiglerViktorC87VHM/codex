import type { PageBlock } from './builder-blocks';

export interface BuilderStoreConfig {
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  logoUrl: string;
}

export interface BuilderPageSettings {
  backgroundColor?: string;
  seoDescription?: string;
}

export interface BuilderPage {
  id: string;
  name: string;
  slug: string;
  isHome: boolean;
  settings: BuilderPageSettings;
  blocks: PageBlock[];
  isLoaded?: boolean;
}

export interface DraftContent {
  revision: string;
  config?: BuilderStoreConfig;
  pages: BuilderPage[];
  activePageId?: string;
}

export interface DraftInfo {
  id: string;
  scope: string;
  savedAt: number;
  bytes: number;
  revision: string;
}

export const draftRetentionMs = 7 * 24 * 60 * 60 * 1000;
const maxDraftBytes = 16 * 1024 * 1024;
const maxTotalBytes = 80 * 1024 * 1024;
const maxDrafts = 24;
const maxScopeDrafts = 5;

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode, work: (metadata: IDBObjectStore, bodies: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const opening = indexedDB.open('store-builder-drafts', 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('metadata', { keyPath: 'id' });
    opening.result.createObjectStore('bodies');
  };
  const db = await request(opening);
  db.onversionchange = () => db.close();
  try {
    const tx = db.transaction(['metadata', 'bodies'], mode);
    const complete = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Draft transaction aborted'));
    });
    try {
      const result = await work(tx.objectStore('metadata'), tx.objectStore('bodies'));
      await complete;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* The browser may already have aborted. */ }
      await complete.catch(() => undefined);
      throw error;
    }
  } finally { db.close(); }
}

function remove(metadata: IDBObjectStore, bodies: IDBObjectStore, id: string) {
  metadata.delete(id);
  bodies.delete(id);
}

async function unexpired(metadata: IDBObjectStore, bodies: IDBObjectStore) {
  const records = await request(metadata.getAll()) as DraftInfo[];
  const cutoff = Date.now() - draftRetentionMs;
  for (const record of records) {
    if (record.savedAt < cutoff) remove(metadata, bodies, record.id);
  }
  return records.filter(record => record.savedAt >= cutoff);
}

export async function listBuilderDrafts(scope: string): Promise<DraftInfo[]> {
  return transaction('readwrite', async (metadata, bodies) =>
    (await unexpired(metadata, bodies)).filter(record => record.scope === scope)
      .sort((a, b) => b.savedAt - a.savedAt));
}

export async function readBuilderDraft(scope: string, info: DraftInfo): Promise<DraftContent | null> {
  return transaction('readonly', async (metadata, bodies) => {
    const current = await request(metadata.get(info.id)) as DraftInfo | undefined;
    if (current?.scope !== scope || current.savedAt !== info.savedAt || current.savedAt < Date.now() - draftRetentionMs) {
      return null;
    }
    const encoded = await request(bodies.get(info.id));
    return typeof encoded === 'string' ? JSON.parse(encoded) as DraftContent : null;
  });
}

export async function discardBuilderDraft(scope: string, info: DraftInfo): Promise<boolean> {
  return transaction('readwrite', async (metadata, bodies) => {
    const current = await request(metadata.get(info.id)) as DraftInfo | undefined;
    if (current?.scope !== scope || current.savedAt !== info.savedAt) return false;
    remove(metadata, bodies, info.id);
    return true;
  });
}

export async function writeBuilderDraft(
  scope: string, id: string, content: DraftContent, replaced?: DraftInfo,
): Promise<DraftInfo> {
  const encoded = JSON.stringify(content);
  const bytes = new Blob([encoded]).size;
  if (bytes > maxDraftBytes) throw new DOMException('Draft limit', 'QuotaExceededError');
  return transaction('readwrite', async (metadata, bodies) => {
    const records = await unexpired(metadata, bodies);
    const current = records.find(record => record.id === id);
    if (current && current.scope !== scope) throw new Error('Invalid draft scope');
    const source = records.find(record =>
      record.id === replaced?.id && record.scope === scope && record.savedAt === replaced.savedAt);
    const others = records.filter(record => record !== current && record !== source);
    if (others.length >= maxDrafts || others.filter(record => record.scope === scope).length >= maxScopeDrafts ||
        others.reduce((sum, record) => sum + record.bytes, bytes) > maxTotalBytes) {
      throw new DOMException('Draft quota', 'QuotaExceededError');
    }
    const info = {
      scope, id, revision: content.revision, bytes,
      savedAt: Math.max(Date.now(), (current?.savedAt ?? 0) + 1),
    };
    metadata.put(info);
    bodies.put(encoded, id);
    if (source && source.id !== id) remove(metadata, bodies, source.id);
    return info;
  });
}
