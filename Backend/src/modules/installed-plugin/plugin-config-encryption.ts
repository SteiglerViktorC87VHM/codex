import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';

const format = '__codexInstalledPluginConfig';
const keyIdPattern = /^[A-Za-z0-9_-]{1,48}$/;
const unavailable = () =>
  new ServiceUnavailableException('A tárolt pluginkonfiguráció nem olvasható.');
type ConfigRow = {
  id: string;
  store_id: string;
  plugin_id: string;
  config: unknown;
};
type Envelope = {
  [format]: 1;
  keyId: string;
  nonce: string;
  tag: string;
  ciphertext: string;
};
type Keyring = { active: string; keys: Map<string, Buffer> };

export function pluginConfigObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decode(value: unknown, length?: number): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value))
    throw unavailable();
  const data = Buffer.from(value, 'base64url');
  if (
    data.toString('base64url') !== value ||
    (length !== undefined && data.length !== length)
  )
    throw unavailable();
  return data;
}

export function pluginConfigKeyring(
  active = process.env.PLUGIN_CONFIG_ACTIVE_KEY,
  raw = process.env.PLUGIN_CONFIG_KEYS,
): Keyring | undefined {
  if (active === undefined && raw === undefined) return;
  try {
    const values: unknown = JSON.parse(raw ?? '');
    if (!active || !keyIdPattern.test(active) || !pluginConfigObject(values))
      throw unavailable();
    const keys = new Map<string, Buffer>();
    for (const [id, value] of Object.entries(values)) {
      if (!keyIdPattern.test(id)) throw unavailable();
      keys.set(id, decode(value, 32));
    }
    if (!keys.has(active)) throw unavailable();
    return { active, keys };
  } catch {
    throw new Error(
      'Invalid PLUGIN_CONFIG_ACTIVE_KEY or PLUGIN_CONFIG_KEYS configuration.',
    );
  }
}

function authenticatedContext(row: ConfigRow, keyId: string): Buffer {
  if (!row.id || !row.store_id || !row.plugin_id) throw unavailable();
  return Buffer.from(
    JSON.stringify([
      format,
      1,
      keyId,
      row.id.toLowerCase(),
      row.store_id.toLowerCase(),
      row.plugin_id.toLowerCase(),
    ]),
  );
}

function isEnvelope(value: unknown): value is Record<string, unknown> {
  return pluginConfigObject(value) && Object.hasOwn(value, format);
}

export function readPluginConfig(
  row: ConfigRow,
  keyring = pluginConfigKeyring(),
): unknown {
  const value = row.config;
  if (!isEnvelope(value)) return value;
  try {
    if (value[format] !== 1 || typeof value.keyId !== 'string')
      throw unavailable();
    const key = keyring?.keys.get(value.keyId);
    if (!key) throw unavailable();
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      decode(value.nonce, 12),
    );
    decipher.setAAD(authenticatedContext(row, value.keyId));
    decipher.setAuthTag(decode(value.tag, 16));
    const data = Buffer.concat([
      decipher.update(decode(value.ciphertext)),
      decipher.final(),
    ]);
    const config: unknown = JSON.parse(data.toString('utf8'));
    return config;
  } catch {
    throw unavailable();
  }
}

export function writePluginConfig<T>(
  row: ConfigRow,
  value: T,
  keyring = pluginConfigKeyring(),
): T | Envelope {
  if (isEnvelope(value))
    throw new BadRequestException('Érvénytelen pluginkonfiguráció.');
  if (value == null) return value;
  if (!keyring) {
    if (isEnvelope(row.config)) throw unavailable();
    return value;
  }
  const key = keyring.keys.get(keyring.active);
  if (!key) throw unavailable();
  row.id ||= randomUUID();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(authenticatedContext(row, keyring.active));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final(),
  ]);
  return {
    [format]: 1,
    keyId: keyring.active,
    nonce: nonce.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
  };
}

export function rekeyPluginConfig(row: ConfigRow, keyring: Keyring): unknown {
  const value = readPluginConfig(row, keyring);
  return isEnvelope(row.config) && row.config.keyId === keyring.active
    ? row.config
    : writePluginConfig(row, value, keyring);
}
