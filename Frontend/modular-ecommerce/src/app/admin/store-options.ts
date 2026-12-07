export type StoreOption = { id: string; name: string; slug?: string };

export function readStoreOptions(value: unknown): StoreOption[] {
  if (!Array.isArray(value)) return [];
  const rows: unknown[] = value;
  return rows.flatMap(row => {
    if (typeof row !== 'object' || row === null ||
        !('id' in row) || typeof row.id !== 'string' || !row.id ||
        !('name' in row) || typeof row.name !== 'string') return [];
    return [{
      id: row.id,
      name: row.name,
      slug: 'slug' in row && typeof row.slug === 'string' ? row.slug : undefined,
    }];
  });
}
