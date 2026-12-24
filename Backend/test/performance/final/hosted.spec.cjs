const { validate } = require('./hosted.cjs');
const assert = require('node:assert/strict');
const options = {
  base: 'https://staging.example.test',
  authorizedHost: 'staging.example.test',
  ownerApproved: true,
  syntheticOnly: true,
  providerApproved: true,
  budgetChecked: true,
  commit: 'a'.repeat(40),
  mode: 'A',
  repeat: 1,
  maxRequests: 4000,
  maxBytes: 1e8,
  maxVU: 10,
  vu: 10,
  region: 'test',
  plan: 'fixture',
  costCap: 'zero',
  generator: 'example',
  stores: [1, 2].map((n) => ({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa' + n,
    page: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb' + n,
    token: 'x'.repeat(100),
  })),
};
validate(options);
for (const part of [
  { ownerApproved: false },
  { authorizedHost: 'other.example.test' },
  { providerApproved: false },
  { base: 'http://staging.example.test' },
  { budgetChecked: false },
  { maxRequests: 0 },
  { vu: 50, maxVU: 50 },
  { vu: 10000, maxVU: 10000 },
])
  assert.throws(() => validate({ ...options, ...part }));
