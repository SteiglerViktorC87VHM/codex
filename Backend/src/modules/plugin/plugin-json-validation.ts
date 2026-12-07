import { BadRequestException } from '@nestjs/common';

// These limits bound configuration size and JSON parsing/storage costs. They do
// not define a provider's credentials or mean that an installation is ready.
const MAX_DEPTH = 8;
const MAX_NODES = 1000;
const MAX_BYTES = 65536;
const MAX_STRING = 8192;
const MAX_FIELDS = 64;
const forbiddenKeys = new Set(['__proto__', 'prototype', 'constructor']);

function invalid(): never {
  // Never echo credential values or untrusted field names in an error.
  throw new BadRequestException(
    'Érvénytelen vagy túl nagy pluginkonfiguráció.',
  );
}

function plainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validString(value: string): boolean {
  // PostgreSQL JSONB rejects NUL and unpaired UTF-16 surrogate code units.
  if (value.includes('\u0000')) return false;
  for (let i = 0; i < value.length; i++) {
    const n = value.charCodeAt(i);
    if (n >= 0xd800 && n <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (n >= 0xdc00 && n <= 0xdfff) return false;
  }
  return true;
}

export function validatePluginConfig(value: unknown): void {
  if (!plainObject(value)) invalid();
  const seen = new Set<object>();
  let nodes = 0;
  function walk(v: unknown, depth: number): void {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) invalid();
    if (v === null || typeof v === 'boolean') return;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) invalid();
      return;
    }
    if (typeof v === 'string') {
      if (v.length > MAX_STRING || !validString(v)) invalid();
      return;
    }
    if (typeof v !== 'object' || seen.has(v)) invalid();
    if (!Array.isArray(v) && !plainObject(v)) invalid();
    seen.add(v);
    if (Array.isArray(v)) {
      if (v.length > MAX_NODES || Reflect.ownKeys(v).length !== v.length + 1)
        invalid();
      for (let i = 0; i < v.length; i++) {
        const d = Object.getOwnPropertyDescriptor(v, String(i));
        if (!d || !d.enumerable || !('value' in d)) invalid();
        walk(d.value, depth + 1);
      }
    } else {
      const keys = Reflect.ownKeys(v);
      if (keys.length > MAX_NODES) invalid();
      for (const key of keys) {
        if (
          typeof key !== 'string' ||
          !key.length ||
          key.length > 128 ||
          forbiddenKeys.has(key) ||
          /[\u0000-\u001f\u007f]/.test(key) ||
          !validString(key)
        )
          invalid();
        const d = Object.getOwnPropertyDescriptor(v, key);
        if (!d || !d.enumerable || !('value' in d)) invalid();
        walk(d.value, depth + 1);
      }
    }
    seen.delete(v);
  }
  walk(value, 0);
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_BYTES) invalid();
}

export function validatePluginEnabled(value: unknown): void {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new BadRequestException('Érvénytelen pluginállapot.');
  }
}

const allowedFieldTypes = new Set([
  'text',
  'password',
  'number',
  'email',
  'url',
  'tel',
]);
function manifestError(): never {
  throw new BadRequestException('Érvénytelen pluginmanifest.');
}
function hasOnly(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((k) => keys.includes(k));
}
function isText(v: unknown, max: number, allowEmpty = false): v is string {
  return (
    typeof v === 'string' &&
    v.length <= max &&
    (allowEmpty || !!v.trim()) &&
    validString(v)
  );
}
function safeActionUrl(v: unknown): boolean {
  if (
    typeof v !== 'string' ||
    !v ||
    v.length > 2048 ||
    /[\s\\\u0000-\u001f\u007f]/.test(v)
  )
    return false;
  // Existing UI accepts a backend-relative path, or an absolute endpoint.
  // The frontend appends ?storeId=..., so query/hash are intentionally rejected.
  if (v.startsWith('/')) {
    return (
      /^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\/?$/.test(v) &&
      !v.split('/').some((part) => part === '.' || part === '..')
    );
  }
  try {
    if (!/^https?:\/\//i.test(v)) return false;
    const u = new URL(v);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return (
      (u.protocol === 'https:' || (local && u.protocol === 'http:')) &&
      !u.username &&
      !u.password &&
      !v.includes('?') &&
      !v.includes('#')
    );
  } catch {
    return false;
  }
}

export function validatePluginManifest(value: unknown): void {
  if (value === null) return; // Optional manifest may be removed as before.
  validatePluginConfig(value);
  if (!plainObject(value)) manifestError();
  if (value.authType === 'OAUTH') {
    if (
      !hasOnly(value, ['authType', 'actionUrl']) ||
      !safeActionUrl(value.actionUrl)
    )
      manifestError();
    return;
  }
  if (
    value.authType !== 'API_KEY' ||
    !hasOnly(value, ['authType', 'fields']) ||
    !Array.isArray(value.fields) ||
    value.fields.length > MAX_FIELDS
  )
    manifestError();
  const names = new Set<string>();
  for (const field of value.fields) {
    if (
      !plainObject(field) ||
      !hasOnly(field, ['name', 'label', 'type', 'tooltip']) ||
      typeof field.name !== 'string' ||
      !/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(field.name) ||
      forbiddenKeys.has(field.name) ||
      field.name === 'destinationAccountId' ||
      names.has(field.name) ||
      !isText(field.label, 120) ||
      typeof field.type !== 'string' ||
      !allowedFieldTypes.has(field.type) ||
      (field.tooltip !== undefined && !isText(field.tooltip, 500, true))
    )
      manifestError();
    names.add(field.name);
  }
}
