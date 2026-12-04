import { fetchWithAuth } from './api';

export interface RecipientOption {
  id: string;
  name: string;
  detail: string;
}

function readTargets(value: unknown): { items: RecipientOption[]; total: number } {
  if (!value || typeof value !== 'object' || !('items' in value) || !Array.isArray(value.items) ||
      !('total' in value) || typeof value.total !== 'number' || !Number.isSafeInteger(value.total) || value.total < 0) {
    throw new Error('Érvénytelen címzettlista.');
  }
  const items: unknown[] = value.items;
  return { total: value.total, items: items.map(item => {
    if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string' ||
        !('name' in item) || typeof item.name !== 'string' || !('detail' in item) || typeof item.detail !== 'string') {
      throw new Error('Érvénytelen címzett.');
    }
    return { id: item.id, name: item.name, detail: item.detail };
  }) };
}

export const recipientLimit = 30;

export async function loadRecipientOptions(kind: 'STORE' | 'USER', search: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ kind, search, page: String(page), limit: String(recipientLimit) });
  return readTargets(await fetchWithAuth(`/notifications/recipient-options?${params}`, { signal }));
}
