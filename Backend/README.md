<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).

## PostgreSQL migrations

Run commands from `Backend` after providing `DATABASE_HOST`, `DATABASE_PORT`,
`DATABASE_USER`, `DATABASE_PASS` and `DATABASE_NAME` in the process or local
`.env`. Use a separate development or test database for validation.

- Empty database: run `npm run build`, then `npm run db:migrate` and
  `npm run db:status` before starting the API.
- Existing database previously managed by synchronization: back it up and
  stop application writes. On a restored test copy, run `npm run build`,
  `npm run db:adopt-baseline`, `npm run db:migrate` and `npm run db:status`.
  Adoption records the initial migration only when the schema matches the
  checked-in baseline. If adoption rejects a schema, review and reconcile
  the differences before continuing. Use the same sequence on the target
  after verifying the copy and schedule.
- Disposable local databases may opt in to TypeORM synchronization with
  `NODE_ENV=development DATABASE_SYNCHRONIZE=true`. Use migrations for
  persistent databases and initialize PostgreSQL's required `uuid-ossp`
  extension through a database administrator if the migration user cannot
  create it.

Authentication uses Redis for shared attempt limits. Set `FRONTEND_URL` to
the browser-facing frontend URL for CORS and password reset links. Configure
`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and
`SMTP_FROM` for email delivery. Set `STRIPE_WEBHOOK_SECRET` for Stripe
webhook verification using the secret from the matching webhook endpoint.

### Phase 3 deployment

Run `npm run build` and `npm run db:migrate` before deploying the updated API.
The new migration adds indexes for `orders.store_id`, `order_items.order_id`,
and `products.storeId`. The migration uses regular transactional index
creation. Schedule it for a maintenance window on databases with large
tables or sustained writes. Deploy the frontend and API together.
The builder now sends its loaded pages as one atomic JSON request with a
50 MB total body limit. The existing individual write endpoints remain
available.

For local password-reset validation, point `SMTP_HOST` and `SMTP_PORT` at
a loopback Mailpit instance, leave SMTP authentication unset, and set
`FRONTEND_URL` to the local frontend's origin. Use only synthetic addresses.
Production SMTP delivery requires deployment-specific credentials and TLS
configuration.

### Rotate the previously exposed Stripe API key

1. In the Stripe Dashboard identify the affected API key by its metadata and
   activity. Review activity and the API key's permissions.
2. Create a replacement with the permissions the integration requires. Store
   it in the deployment's secure configuration as `STRIPE_SECRET_KEY`.
3. Deploy the replacement to every process that uses the previous key.
   Validate the replacement in the appropriate Stripe test environment.
4. Revoke the exposed key through the Stripe Dashboard and review usage
   around the exposure period. The key's presence in past Git commits
   persists until repository history is independently remediated.
5. Verify that the configured webhook endpoint has its own
   `STRIPE_WEBHOOK_SECRET`. Rotate that secret independently if it was
   exposed. Use the signing secret from the corresponding endpoint and
   verify delivery in Stripe's test environment.

### Phase 4 production defaults

Swagger is disabled by default when `NODE_ENV=production`. Set
`SWAGGER_ENABLED=true` only if the deployment intentionally serves the
documentation. Set `SWAGGER_ENABLED=false` to disable it in development.
Configure `TRUST_PROXY_HOPS` to match the deployment's trusted proxy topology.
The rate limiter and login audit both use the address resolved by Express.

Webhook audit views return selected event fields and associated identifiers.
New payment event records omit payload fields outside this allowlist. Audit
views also mask full configuration values in historical plugin audit records.
Review access to historical backups and database snapshots and rotate provider
credentials previously stored in raw logs in accordance with retention policy.

### Webhook audit pagination

`GET /webhook-events?page=1&limit=50&search=...` returns
`{ items, page, limit, hasNext }`. Page starts at 1, with a maximum of 1000.
Limit defaults to 50 and accepts 1 through 100. Results are sorted by
creation timestamp and ID descending. Invalid numeric parameters return 400.
Without a page parameter the response retains its array shape and returns
the first bounded result set. Search, tenant access and payload projection
apply to both modes.

### Notification inbox pagination

`GET /notifications/my-notifications/page?offset=0&limit=30` returns
`{ items, total, unreadCount, nextOffset }` for the authenticated user.
Offset defaults to 0. Limit defaults to 30 and accepts 1 through 100.
Results use descending creation timestamp and ID. A null `nextOffset`
indicates the last page. Invalid parameters return 400.

The previous notification array endpoint remains available. Marking all as
read and deleting all still apply to the caller's entire inbox.

### Functional Chromium smoke test

Start the API against a migrated, dedicated synthetic database, with local
Redis and a loopback SMTP sink or an unused loopback SMTP port. Start the
production frontend with its API origin configured. The defaults in the
smoke script are API port 3500 and frontend port 3501.

From `Frontend/modular-ecommerce`, run
`SMOKE_SYNTHETIC_DB=yes node test/browser-functional.cjs` with Playwright
available. `PLAYWRIGHT_PACKAGE` can point to an existing Playwright package,
and `CHROMIUM_PATH` can select an installed Chromium binary. Set
`SMOKE_ADMIN_PASSWORD` in the test process for the synthetic administrator
case. The default synthetic admin address is `admin@platform.hu`, which can
be overridden with `SMOKE_ADMIN_EMAIL`. The suite writes fixtures and leaves
them in the dedicated test database for inspection.

Set `SMOKE_MAILPIT_URL` to the local Mailpit HTTP origin to also assert real
SMTP delivery, including the order ID, product and price in the confirmation.
The test interrupts the Stripe JavaScript request and verifies that cash-on-delivery
still completes. It changes the fixture product price after the cart was populated
to check the 409 response and explicit reconfirmation.
