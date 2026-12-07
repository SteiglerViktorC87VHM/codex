export function auditMetadata(
  entityType: string,
  metadata: Record<string, unknown> = {},
): Record<string, unknown> {
  if (entityType?.toUpperCase() !== 'INSTALLED_PLUGIN') return metadata;
  const redactConfig = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(redactConfig);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        key.toLowerCase() === 'config'
          ? { redacted: true }
          : redactConfig(entry),
      ]),
    );
  };
  return redactConfig(metadata) as Record<string, unknown>;
}
