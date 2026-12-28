import { INestApplication, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ROLES_KEY } from '../src/modules/auth/decorators/roles.decorator';
import { STORE_PERMISSION_KEY } from '../src/modules/auth/decorators/require-store-permission.decorator';
import { Role } from '../src/modules/user/enum/role.enum';
import { User } from '../src/modules/user/entities/user.entity';

interface Policy {
  route: string;
  handler: string;
  guards: string[];
  roles: Role[];
  permission: string | null;
}

function readPolicies(app: INestApplication): Policy[] {
  const policies = new Map<string, Policy>();
  const reflector = app.get(Reflector);
  const scanner = new MetadataScanner();
  for (const { controllers } of app.get(ModulesContainer).values()) {
    for (const { metatype } of controllers.values()) {
      if (!metatype) continue;
      const prefix = Reflect.getMetadata(PATH_METADATA, metatype);
      if (prefix === undefined) continue;
      for (const name of scanner.getAllMethodNames(metatype.prototype)) {
        const method = metatype.prototype[name];
        const verb: RequestMethod | undefined = Reflect.getMetadata(
          METHOD_METADATA,
          method,
        );
        if (verb === undefined) continue;
        const path = Reflect.getMetadata(PATH_METADATA, method);
        const context = [method, metatype];
        for (const base of [prefix].flat()) {
          for (const suffix of [path].flat()) {
            const route =
              RequestMethod[verb] +
              ' /' +
              [base, suffix].join('/').split('/').filter(Boolean).join('/');
            expect(policies.has(route)).toBe(false);
            policies.set(route, {
              route,
              handler: `${metatype.name}.${name}`,
              guards: reflector
                .getAllAndMerge<
                  { name: string }[]
                >(GUARDS_METADATA, [metatype, method])
                .map((guard) => guard.name),
              roles:
                reflector.getAllAndOverride<Role[]>(ROLES_KEY, context) ?? [],
              permission:
                reflector.getAllAndOverride<string>(
                  STORE_PERMISSION_KEY,
                  context,
                ) ?? null,
            });
          }
        }
      }
    }
  }

  const express = app.getHttpAdapter().getInstance() as {
    router: {
      stack: { route?: { methods: Record<string, boolean>; path: string } }[];
    };
  };
  const runtime = express.router.stack.flatMap(({ route }) =>
    route
      ? Object.keys(route.methods).map(
          (method) => `${method.toUpperCase()} ${route.path}`,
        )
      : [],
  );
  expect([...policies.keys()].sort()).toEqual(runtime.sort());
  return [...policies.values()].sort((a, b) => a.route.localeCompare(b.route));
}

describe('HTTP authorization inventory and mandatory admission', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => app?.close());

  it('denies guest and unusable sessions at every mandatory JWT endpoint and applies declared platform roles', async () => {
    const policies = readPolicies(app);
    const protectedPolicies = policies.filter((policy) =>
      policy.guards.includes('JwtAuthGuard'),
    );
    expect(protectedPolicies.length).toBeGreaterThan(50);
    const database = app.get(DataSource);
    const users = database.getRepository(User);
    const buyer = await users.save({
      email: `authorization-audit-${randomUUID()}@example.test`,
      password: 'synthetic-only',
      role: Role.USER,
    });
    const jwt = app.get(JwtService);
    const current = jwt.sign({
      sub: buyer.id,
      role: buyer.role,
      pv: 0,
      jti: randomUUID(),
    });
    const expired = jwt.sign(
      { sub: buyer.id, role: buyer.role, pv: 0, jti: randomUUID() },
      { expiresIn: -1 },
    );
    const external = jest.spyOn(globalThis, 'fetch');
    const snapshot = () =>
      database.query(
        `SELECT
         (SELECT count(*) FROM products) AS products,
         (SELECT count(*) FROM orders) AS orders,
         (SELECT count(*) FROM stores) AS stores,
         (SELECT count(*) FROM store_member) AS members,
         (SELECT count(*) FROM notifications) AS notifications,
         (SELECT count(*) FROM audit_logs) AS audit,
         (SELECT count(*) FROM audit_pending) AS pending`,
      );
    const results: Record<string, Record<string, number>> = {};
    try {
      const before = await snapshot();
      const http = request(app.getHttpServer());
      for (const policy of protectedPolicies) {
        const [method, path] = policy.route.split(' ');
        const uri = path.replace(/:[A-Za-z][A-Za-z0-9_]*/g, randomUUID());
        const invoke = async (bearer?: string) => {
          const verb = method.toLowerCase() as
            | 'get'
            | 'post'
            | 'patch'
            | 'put'
            | 'delete';
          const call = http[verb](uri);
          return bearer ? call.auth(bearer, { type: 'bearer' }) : call;
        };
        const status: Record<string, number> = {};
        for (const [actor, bearer] of [
          ['guest', undefined],
          ['invalid_session', 'invalid-session'],
          ['expired_session', expired],
        ] as const) {
          const response = await invoke(bearer);
          expect({
            route: policy.route,
            actor,
            status: response.status,
          }).toEqual({
            route: policy.route,
            actor,
            status: 401,
          });
          expect(response.body).toMatchObject({ statusCode: 401 });
          status[actor] = response.status;
        }
        if (
          policy.guards.includes('RolesGuard') &&
          policy.roles.length &&
          !policy.roles.includes(Role.USER)
        ) {
          const response = await invoke(current);
          expect({ route: policy.route, status: response.status }).toEqual({
            route: policy.route,
            status: 403,
          });
          expect(response.body).toMatchObject({ statusCode: 403 });
          status.buyer = response.status;
        }
        results[policy.route] = status;
      }
      expect(await snapshot()).toEqual(before);
      expect(external).not.toHaveBeenCalled();
      if (process.env.AUTHORIZATION_EVIDENCE_FILE) {
        writeFileSync(
          process.env.AUTHORIZATION_EVIDENCE_FILE,
          JSON.stringify({ policies, results }, null, 2) + '\n',
        );
      }
    } finally {
      external.mockRestore();
      await users.delete(buyer.id);
    }
  }, 30_000);
});
