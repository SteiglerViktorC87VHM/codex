import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createClient } from '@keyv/redis';
import { redisConnection } from '../src/config/runtime-config';
import { AppModule } from '../src/app.module';
import { ExternalIdentity } from '../src/modules/auth/entities/external-identity.entity';
import { digest } from '../src/modules/auth/external/oauth.service';
import { OAuthFlowStore } from '../src/modules/auth/external/oauth-flow.store';
import { User } from '../src/modules/user/entities/user.entity';
import { MailService } from '../src/modules/mail/mail.service';
import { Role } from '../src/modules/user/enum/role.enum';

import { Store } from '../src/modules/store/entities/store.entity';
import { StoreRole } from '../src/modules/store-team/entities/store-role.entity';
import { StoreMember } from '../src/modules/store-team/entities/store-member.entity';
import { LoginAuditLog } from '../src/modules/auth/entities/login-audit-log.entity';

const { installOAuthFixture } = require('./browser/oauth-fixture.cjs') as {
  installOAuthFixture(): () => void;
};

describe('External OAuth HTTP and local account persistence', () => {
  let app: INestApplication;
  let database: DataSource;
  let stopFixture: () => void;
  let address: string;
  const prefix = `oauth-e2e-${randomUUID()}`;
  const email = (label: string) => `${prefix}-${label}@gmail.com`;
  const password = 'Synthetic-password-42';
  const base = '/auth/external';
  const sendExternalVerification = jest
    .fn<Promise<void>, [string, string]>()
    .mockResolvedValue(undefined);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    process.env.OAUTH_GOOGLE_ENABLED = 'true';
    process.env.OAUTH_GOOGLE_CLIENT_ID = 'fixture-client';
    process.env.OAUTH_GOOGLE_CLIENT_SECRET = 'fixture-secret';
    process.env.OAUTH_MICROSOFT_ENABLED = 'true';
    process.env.OAUTH_MICROSOFT_CLIENT_ID = 'fixture-ms';
    process.env.OAUTH_MICROSOFT_CLIENT_SECRET = 'fixture-ms-secret';
    process.env.OAUTH_MICROSOFT_TENANT_ID =
      'a4d469a6-a7db-46da-99b7-b74b503cc38c';
    process.env.OAUTH_FACEBOOK_ENABLED = 'true';
    process.env.OAUTH_FACEBOOK_CLIENT_ID = '1234567';
    process.env.OAUTH_FACEBOOK_CLIENT_SECRET = 'fixture-meta-secret';
    stopFixture = installOAuthFixture();
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue({ sendExternalVerification })
      .compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.defineProperty(req, 'ip', { value: address });
      next();
    });
    await app.init();
    database = app.get(DataSource);
  });

  beforeEach(() => {
    address = `fd00::${randomBytes(8).toString('hex').match(/.{4}/g)?.join(':')}`;
  });

  afterAll(async () => {
    if (database)
      await database
        .getRepository(Store)
        .createQueryBuilder()
        .delete()
        .where('slug LIKE :prefix', { prefix: `${prefix}%` })
        .execute();
    if (database)
      await database
        .getRepository(User)
        .createQueryBuilder()
        .delete()
        .where('email LIKE :prefix', { prefix: `${prefix}%` })
        .execute();
    await app?.close();
    stopFixture?.();
  });

  async function begin(
    subject: string,
    address: string,
    options: {
      provider?: string;
      token?: string;
      claims?: Record<string, unknown>;
      invalidSignature?: boolean;
      returnTo?: string;
    } = {},
  ) {
    const proof = randomBytes(32).toString('base64url');
    const provider = options.provider ?? 'google';
    const endpoint = request(server()).post(
      `${base}/${provider}/${options.token ? 'link' : 'start'}`,
    );
    if (options.token) endpoint.set('Authorization', `Bearer ${options.token}`);
    const { body } = await endpoint
      .send({ challenge: digest(proof), returnTo: options.returnTo })
      .expect(201);
    const url = new URL(body.authorizationUrl);
    const code = Buffer.from(
      JSON.stringify({
        subject,
        email: address,
        nonce: url.searchParams.get('nonce'),
        callback: url.searchParams.get('redirect_uri'),
        challenge: url.searchParams.get('code_challenge'),
        claims: options.claims,
        invalidSignature: options.invalidSignature,
      }),
    ).toString('base64url');
    expect(url.searchParams.get('code_challenge_method')).toBe(
      provider === 'facebook' ? null : 'S256',
    );
    expect(url.searchParams.get('state')).toBe(body.state);
    return { provider, state: body.state as string, code, proof };
  }

  const complete = (
    input: Awaited<ReturnType<typeof begin>>,
    token?: string,
  ) => {
    const call = request(server()).post(
      `${base}/${input.provider}/${token ? 'link/' : ''}complete`,
    );
    return (token ? call.set('Authorization', `Bearer ${token}`) : call).send(
      input,
    );
  };

  it('lists only public provider names and keeps the response out of caches', async () => {
    const { headers, body } = await request(server())
      .get(`${base}/providers`)
      .expect(200);
    expect(body).toEqual({ providers: ['google', 'microsoft', 'facebook'] });
    expect(headers['cache-control']).toBe('no-store');
  });

  it('reports Redis unavailability without issuing or accepting a local OAuth flow', async () => {
    const offline = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve, reject) => {
      offline.once('error', reject);
      offline.listen(0, '127.0.0.1', resolve);
    });
    try {
      const endpoint = offline.address();
      if (!endpoint || typeof endpoint === 'string')
        throw new Error('Expected socket address');
      const redisUrl = process.env.REDIS_URL;
      let flows: OAuthFlowStore;
      try {
        process.env.REDIS_URL = `redis://127.0.0.1:${endpoint.port}`;
        flows = new OAuthFlowStore();
      } finally {
        if (redisUrl === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = redisUrl;
      }
      try {
        await expect(
          flows.put('fixture', { binding: 'local-only' }),
        ).rejects.toMatchObject({ status: 503 });
        await expect(flows.take('fixture', 'local-only')).rejects.toMatchObject(
          { status: 503 },
        );
      } finally {
        flows.onModuleDestroy();
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        offline.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it('creates one buyer under concurrent callbacks and preserves its local role when signing in again', async () => {
    const subject = `${prefix}-concurrent`;
    const address = email('concurrent');
    const a = await begin(subject, address, {
      returnTo: '/shop/fixture/checkout',
    });
    const b = await begin(subject, address);
    const results = await Promise.all([complete(a), complete(b)]);
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    expect(results[0].body.returnTo).toBe('/shop/fixture/checkout');
    const users = await database.getRepository(User).findBy({ email: address });
    expect(users.map((user) => user.role)).toEqual([Role.USER]);
    expect(
      await database
        .getRepository(ExternalIdentity)
        .countBy({ userId: users[0].id }),
    ).toBe(1);
    await complete(a).expect(401);
    const token = results[0].body.access_token as string;
    await request(server())
      .delete(`${base}/connections/google`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
    await database
      .getRepository(User)
      .update(users[0].id, { disabledAt: new Date() });
    await request(server())
      .get(`${base}/connections`)
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    await complete(await begin(subject, address)).expect(401);
  });

  it('requires an authenticated local session to link an existing account and leaves password login usable', async () => {
    const address = email('owner');
    const local = await database.getRepository(User).save({
      email: address,
      password: await bcrypt.hash(password, 4),
      role: Role.STORE_OWNER,
    });
    const subject = `${prefix}-owner`;
    await complete(await begin(subject, address.toUpperCase())).expect(409);
    const signIn = () =>
      request(server())
        .post('/auth/login')
        .send({ email: address, password })
        .expect(201);
    const { body } = await signIn();
    const token = body.access_token as string;
    const link = await begin(subject, address, { token });
    await complete(link).expect(401);
    await complete(link, token).expect(201);
    const { body: oauth } = await complete(
      await begin(subject, address),
    ).expect(201);
    expect(
      JSON.parse(
        Buffer.from(oauth.access_token.split('.')[1], 'base64url').toString(),
      ),
    ).toMatchObject({ sub: local.id, role: Role.STORE_OWNER });
    await request(server())
      .get(`${base}/connections`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200, { connections: ['google'] });
    await request(server())
      .delete(`${base}/connections/google`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    await complete(await begin(subject, address)).expect(409);
    await signIn();
  });

  it('checks browser binding and OIDC claims with synthetic provider responses', async () => {
    const subject = `${prefix}-claims`;
    const address = email('claims');
    const pending = await begin(subject, address, {
      returnTo: '//example.test/path',
    });
    await complete({
      ...pending,
      proof: randomBytes(32).toString('base64url'),
    }).expect(401);
    await complete({
      ...pending,
      state: randomBytes(32).toString('base64url'),
    }).expect(401);
    for (const claims of [
      { nonce: 'other' },
      { exp: 10 },
      { aud: 'other-client' },
      { iss: 'https://example.test' },
    ]) {
      await complete(await begin(subject, address, { claims })).expect(401);
    }
    await complete(
      await begin(subject, address, { invalidSignature: true }),
    ).expect(401);
    const { body } = await complete(pending).expect(201);
    expect(body.returnTo).toBeNull();
  });
  it.each(['microsoft', 'facebook'])(
    'requires mailbox confirmation for the first %s login and accepts the linked identity later',
    async (provider) => {
      const subject = `${prefix}-${provider}`;
      const address = email(provider);
      const attempt = await begin(subject, address, { provider });
      const registration = await complete(attempt).expect(201);
      expect(registration.body.access_token).toBeUndefined();
      expect(registration.body.verification.suggestedEmail).toBe(address);
      expect(
        await database.getRepository(User).existsBy({ email: address }),
      ).toBe(false);
      const mail = await request(server())
        .post(`${base}/${provider}/email`)
        .send({
          ticket: registration.body.verification.ticket,
          email: address,
          proof: attempt.proof,
        })
        .expect(201);
      const received = sendExternalVerification.mock.calls.findLast(
        ([recipient]) => recipient === address,
      );
      expect(received).toBeDefined();
      const code = received?.[1] ?? '';
      expect(code).toMatch(/^\d{8}$/);
      const confirm = (entered: string, proof = attempt.proof) =>
        request(server())
          .post(`${base}/${provider}/email/verify`)
          .send({ ticket: mail.body.ticket, code: entered, proof });
      await confirm(code, randomBytes(32).toString('base64url')).expect(401);
      await confirm((code[0] === '0' ? '1' : '0') + code.slice(1)).expect(401);
      const registered = await confirm(code).expect(201);
      expect(typeof registered.body.access_token).toBe('string');
      await confirm(code).expect(401);
      const next = await complete(
        await begin(subject, 'different@example.test', { provider }),
      ).expect(201);
      expect(typeof next.body.access_token).toBe('string');
      const users = await database
        .getRepository(User)
        .findBy({ email: address });
      expect(users.map((user) => user.role)).toEqual([Role.USER]);
    },
  );

  it('rejects a flow expired by Redis without contacting the provider or creating an account', async () => {
    const address = email('expired-flow');
    const flow = await begin(`${prefix}-expired-flow`, address);
    const redis = createClient(redisConnection());
    await redis.connect();
    const exchange = jest.spyOn(globalThis, 'fetch');
    try {
      const key = `auth:oauth:flow:${flow.provider}:${flow.state}`;
      const ttl = await redis.pTTL(key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(600_000);
      await redis.pExpireAt(key, 1);
      expect(await redis.pTTL(key)).toBe(-2);
      await complete(flow).expect(401);
      expect(exchange).not.toHaveBeenCalled();
      expect(
        await database.getRepository(User).existsBy({ email: address }),
      ).toBe(false);
    } finally {
      exchange.mockRestore();
      await redis.quit();
    }
  });

  it.each([
    ['missing provider email', { email: null }],
    ['unverified provider email', { email_verified: false }],
  ])('requires separate mailbox verification for %s', async (label, claims) => {
    const slug = label.replaceAll(' ', '-');
    const address = email(slug);
    const subject = `${prefix}-${slug}`;
    const flow = await begin(subject, address, { claims });
    const registration = await complete(flow).expect(201);
    expect(registration.body.access_token).toBeUndefined();
    expect(registration.body.verification.ticket).toEqual(expect.any(String));
    expect(
      await database.getRepository(User).existsBy({ email: address }),
    ).toBe(false);
    expect(
      await database.getRepository(ExternalIdentity).existsBy({
        provider: 'google',
        subject,
      }),
    ).toBe(false);
  });

  it.each([
    [
      'timeout',
      () =>
        Promise.reject(new DOMException('Synthetic timeout', 'TimeoutError')),
    ],
    ['non-JSON response', () => Promise.resolve(new Response('invalid JSON'))],
  ])(
    'rejects a provider %s and permits a fresh sign-in',
    async (label, respond) => {
      const suffix = label.toLowerCase().replaceAll(' ', '-');
      const address = email(suffix);
      const subject = `${prefix}-${suffix}`;
      const flow = await begin(subject, address);
      const exchange = jest
        .spyOn(globalThis, 'fetch')
        .mockImplementationOnce(respond);
      try {
        const failure = await complete(flow).expect(401);
        expect(failure.body.access_token).toBeUndefined();
        expect(exchange).toHaveBeenCalledTimes(1);
        expect(exchange.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
        expect(
          await database.getRepository(User).existsBy({ email: address }),
        ).toBe(false);
        await complete(flow).expect(401);
        expect(exchange).toHaveBeenCalledTimes(1);
      } finally {
        exchange.mockRestore();
      }
      await complete(await begin(subject, address)).expect(201);
      expect(
        await database.getRepository(User).existsBy({ email: address }),
      ).toBe(true);
    },
  );

  it('keeps independent provider sessions separate when completing sign-in', async () => {
    const address = email('provider-scope');
    const flow = await begin(`${prefix}-provider-scope`, address);
    const exchange = jest.spyOn(globalThis, 'fetch');
    try {
      await complete({ ...flow, provider: 'microsoft' }).expect(401);
      expect(exchange).not.toHaveBeenCalled();
      expect(
        await database.getRepository(User).existsBy({ email: address }),
      ).toBe(false);
      const { body } = await complete(flow).expect(201);
      expect(body.access_token).toEqual(expect.any(String));
      expect(
        await database.getRepository(User).countBy({ email: address }),
      ).toBe(1);
    } finally {
      exchange.mockRestore();
    }
  });

  it('pins the Microsoft directory and checks Facebook app, user and expiry', async () => {
    const identity = `${prefix}-invalid-provider`;
    await complete(
      await begin(identity, email('invalid-tenant'), {
        provider: 'microsoft',
        claims: { tid: 'bad-tenant' },
      }),
    ).expect(401);
    for (const claims of [
      { app_id: '999' },
      { user_id: 'different' },
      { expires_at: 1 },
      { is_valid: false },
    ]) {
      await complete(
        await begin(identity, email('invalid-meta'), {
          provider: 'facebook',
          claims,
        }),
      ).expect(401);
    }
  });

  it('can link three providers to an existing administrator without using service role claims', async () => {
    const address = email('admin');
    const local = await database.getRepository(User).save({
      email: address,
      role: Role.ADMIN,
      password: await bcrypt.hash(password, 4),
    });
    const { body } = await request(server())
      .post('/auth/login')
      .send({ email: address, password })
      .expect(201);
    const token = body.access_token as string;
    for (const provider of ['google', 'microsoft', 'facebook']) {
      const subject = `${prefix}-admin-${provider}`;
      await complete(
        await begin(subject, '', { provider, token }),
        token,
      ).expect(201);
      const signedIn = await complete(
        await begin(subject, '', { provider }),
      ).expect(201);
      const claims = JSON.parse(
        Buffer.from(
          signedIn.body.access_token.split('.')[1],
          'base64url',
        ).toString(),
      );
      expect(claims).toMatchObject({ sub: local.id, role: Role.ADMIN });
    }
    await request(server())
      .get(`${base}/connections`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200, { connections: ['facebook', 'google', 'microsoft'] });
  });
  it('prevents case-variant duplicate accounts across concurrent password and OAuth sign-ups', async () => {
    const address = email('mixed-race');
    const flow = await begin(`${prefix}-mixed-race`, address);
    const results = await Promise.all([
      complete(flow),
      request(server())
        .post('/user')
        .send({ email: address.toUpperCase(), password, role: Role.USER }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(
      await database
        .getRepository(User)
        .createQueryBuilder('account')
        .where('lower(account.email) = :email', { email: address })
        .getCount(),
    ).toBe(1);
  });

  it('preserves delegated access to only the assigned store when signing in externally', async () => {
    const users = database.getRepository(User);
    const local = await users.save({
      email: email('delegate'),
      role: Role.USER,
      password: await bcrypt.hash(password, 4),
    });
    const owner = await users.save({
      email: email('delegate-owner'),
      role: Role.STORE_OWNER,
      password: await bcrypt.hash(password, 4),
    });
    const stores = database.getRepository(Store);
    const assigned = await stores.save({
      name: 'OAuth team fixture',
      slug: `${prefix}-team`,
      owner,
    });
    const foreign = await stores.save({
      name: 'OAuth foreign fixture',
      slug: `${prefix}-foreign`,
      owner,
    });
    const role = await database
      .getRepository(StoreRole)
      .save({ store: assigned, name: 'Builder fixture', canEditBuilder: true });
    const members = database.getRepository(StoreMember);
    const grant = await members.save({ store: assigned, role, user: local });
    const { body } = await request(server())
      .post('/auth/login')
      .send({ email: local.email, password })
      .expect(201);
    const session = body.access_token as string;
    const subject = `${prefix}-delegate`;
    await complete(
      await begin(subject, local.email, { token: session }),
      session,
    ).expect(201);
    const signedIn = await complete(await begin(subject, local.email)).expect(
      201,
    );
    const token = signedIn.body.access_token as string;
    const list = (storeId: string) =>
      request(server())
        .get(`/product/store/${storeId}/builder-options`)
        .set('Authorization', `Bearer ${token}`);
    await list(assigned.id).expect(200);
    await list(foreign.id).expect(403);
    await members.delete(grant.id);
    await list(assigned.id).expect(403);
    const audit = database.getRepository(LoginAuditLog);
    expect(
      await audit.existsBy({
        userId: local.id,
        externalAction: 'link',
        externalProvider: 'google',
        success: true,
      }),
    ).toBe(true);
    expect(
      await audit.existsBy({
        userId: local.id,
        externalAction: 'login',
        externalProvider: 'google',
        success: true,
      }),
    ).toBe(true);
  });
});
