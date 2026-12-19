import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ExternalIdentity } from '../src/modules/auth/entities/external-identity.entity';
import { digest } from '../src/modules/auth/external/oauth.service';
import { User } from '../src/modules/user/entities/user.entity';
import { Role } from '../src/modules/user/enum/role.enum';

const { installGoogleFixture } =
  require('./browser/oauth-google-fixture.cjs') as {
    installGoogleFixture(): () => void;
  };

describe('Google OAuth HTTP and local account persistence', () => {
  let app: INestApplication;
  let database: DataSource;
  let stopFixture: () => void;
  let address: string;
  const prefix = `oauth-e2e-${randomUUID()}`;
  const email = (label: string) => `${prefix}-${label}@gmail.com`;
  const password = 'Synthetic-password-42';
  const base = '/auth/external';
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    process.env.OAUTH_GOOGLE_ENABLED = 'true';
    process.env.OAUTH_GOOGLE_CLIENT_ID = 'fixture-client';
    process.env.OAUTH_GOOGLE_CLIENT_SECRET = 'fixture-secret';
    stopFixture = installGoogleFixture();
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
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
      token?: string;
      claims?: Record<string, unknown>;
      invalidSignature?: boolean;
      returnTo?: string;
    } = {},
  ) {
    const proof = randomBytes(32).toString('base64url');
    const endpoint = request(server()).post(
      `${base}/google/${options.token ? 'link' : 'start'}`,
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
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(body.state);
    return { state: body.state as string, code, proof };
  }

  const complete = (
    input: Awaited<ReturnType<typeof begin>>,
    token?: string,
  ) => {
    const call = request(server()).post(
      `${base}/google/${token ? 'link/' : ''}complete`,
    );
    return (token ? call.set('Authorization', `Bearer ${token}`) : call).send(
      input,
    );
  };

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
    const local = await database
      .getRepository(User)
      .save({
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
});
