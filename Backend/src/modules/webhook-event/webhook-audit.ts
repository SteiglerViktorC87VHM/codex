import type { WebhookEvent } from './entities/webhook-event.entity';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function auditFields(value: unknown, names: readonly string[]) {
  if (!isRecord(value)) return {};
  const fields: Record<string, string | number | boolean> = {};
  for (const name of names) {
    const entry = value[name];
    if (typeof entry === 'string') fields[name] = entry.slice(0, 255);
    else if (typeof entry === 'number' || typeof entry === 'boolean')
      fields[name] = entry;
  }
  return fields;
}

export function webhookAuditPayload(payload: unknown) {
  const event = auditFields(payload, [
    'id',
    'type',
    'order_id',
    'status',
    'payment_method',
    'payment_collected',
    'alert_claimed',
  ]);
  const data = isRecord(payload) ? payload.data : undefined;
  const intent = isRecord(data) ? data.object : undefined;
  if (!intent) return event;
  return {
    ...event,
    data: {
      object: {
        ...auditFields(intent, [
          'id',
          'object',
          'status',
          'amount',
          'amount_received',
          'currency',
        ]),
        metadata: auditFields(isRecord(intent) ? intent.metadata : undefined, [
          'order_id',
          'session_id',
        ]),
      },
    },
  };
}

export function webhookAuditView(event: WebhookEvent) {
  const { id, order_id, plugin_id, event_type, created_at, order, plugin } =
    event;
  return {
    id,
    order_id,
    plugin_id,
    event_type,
    created_at,
    payload: webhookAuditPayload(event.payload),
    order: order ? { id: order.id } : null,
    plugin: plugin ? { id: plugin.id, name: plugin.name } : null,
  };
}
