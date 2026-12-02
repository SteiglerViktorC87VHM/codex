export interface WebhookRow {
  id: string;
  eventType?: string;
  status?: string;
  createdAt?: string;
  payload: unknown;
  order?: { id: string };
  plugin?: { id: string; name?: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function source(value: unknown) {
  if (!isRecord(value) || typeof value.id !== 'string') return undefined;
  return { id: value.id, name: text(value.name) };
}

export function readWebhookPage(data: unknown): { items: WebhookRow[]; page: number; hasNext: boolean } {
  if (!isRecord(data) || !Array.isArray(data.items) ||
      typeof data.page !== 'number' || !Number.isSafeInteger(data.page) || data.page < 1 ||
      typeof data.hasNext !== 'boolean') {
    throw new TypeError('Érvénytelen webhooknapló-válasz.');
  }
  const items = data.items.map((row: unknown): WebhookRow => {
    if (!isRecord(row) || typeof row.id !== 'string' || row.id.length === 0) {
      throw new TypeError('Érvénytelen webhooknapló-bejegyzés.');
    }
    return {
      id: row.id,
      eventType: text(row.eventType) ?? text(row.event_type),
      status: text(row.status),
      createdAt: text(row.created_at),
      payload: row.payload,
      order: source(row.order),
      plugin: source(row.plugin),
    };
  });
  return { items, page: data.page, hasNext: data.hasNext };
}
