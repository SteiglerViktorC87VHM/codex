const assert = require('node:assert/strict');
const { NestFactory } = require('../Backend/node_modules/@nestjs/core');
const { AppModule } = require('../Backend/dist/app.module');

async function run() {
  assert.ok(!process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DATABASE_HOST));
  assert.match(process.env.DATABASE_NAME ?? '', /^codex_coverage(?:_[a-z0-9_]+)?_test$/);
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  try {
    await app.init();
    const express = app.getHttpAdapter().getInstance();
    const routes = new Set(express.router.stack.flatMap(({ route }) =>
      route ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`) : [],
    ));
    assert.ok(routes.has('POST /auth/login') && routes.has('PATCH /product/:id'));
    console.log(JSON.stringify([...routes].sort(), null, 2));
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
