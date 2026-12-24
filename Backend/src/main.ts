import { DependencyErrorFilter } from './dependency-error.filter';
import { NestFactory } from '@nestjs/core';
import type { IncomingMessage } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { NestExpressApplication } from '@nestjs/platform-express';
import { validateRuntimeEnvironment } from './config/runtime-config';
import { pluginConfigKeyring } from './modules/installed-plugin/plugin-config-encryption';
import { AppModule } from './app.module';
import { Logger, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  pluginConfigKeyring();
  const { port, trustedProxyHops, frontendOrigin } =
    validateRuntimeEnvironment();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // Stripe verifies the original webhook body.
  });

  app.useGlobalFilters(new DependencyErrorFilter(app.getHttpAdapter()));
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  if (trustedProxyHops > 0) app.set('trust proxy', trustedProxyHops);
  app.disable('x-powered-by');
  const requestLogger = new Logger('HTTP');
  app.use((request: Request, response: Response, next: NextFunction) => {
    const requestId = randomUUID();
    const start = performance.now();
    response.setHeader('X-Request-ID', requestId);
    response.once('finish', () => {
      if (response.statusCode < 500 && process.env.REQUEST_LOG !== 'true')
        return;
      requestLogger.log(
        JSON.stringify({
          requestId,
          method: request.method,
          status: response.statusCode,
          durationMs: Math.round(performance.now() - start),
        }),
      );
    });
    if (process.env.NODE_ENV === 'production') {
      response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  app.enableCors({
    origin: (origin, callback) => callback(null, origin === frontendOrigin),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
    exposedHeaders: ['X-Request-ID'],
  });

  const swaggerEnabled =
    process.env.SWAGGER_ENABLED === 'true' ||
    (process.env.NODE_ENV !== 'production' &&
      process.env.SWAGGER_ENABLED !== 'false');
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('Modular E-commerce API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  // Builder settings and components can contain embedded media.
  const isJson = (req: IncomingMessage) =>
    /^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '');
  const isBuilderWrite = (req: IncomingMessage) => {
    const path = (req.url ?? '').split('?', 1)[0].replace(/\/$/, '');
    return (
      (req.method === 'PATCH' &&
        /^\/(store|page|component)\/[^/]+$/.test(path)) ||
      (req.method === 'POST' && /^\/(page|component)$/.test(path)) ||
      (req.method === 'PUT' &&
        /^\/component\/(?:page\/[^/]+\/sync|store\/[^/]+\/builder)$/.test(path))
    );
  };
  app.useBodyParser('json', {
    limit: '50mb',
    type: (req) => isJson(req) && isBuilderWrite(req),
  });
  app.useBodyParser('json', {
    limit: '1mb',
    type: (req) => isJson(req) && !isBuilderWrite(req),
  });
  app.useBodyParser('urlencoded', { extended: true, limit: '100kb' });

  await app.listen(port, '0.0.0.0');
  new Logger('Bootstrap').log('API is listening.');
}
void bootstrap().catch((error: unknown) => {
  new Logger('Bootstrap').error(
    error instanceof Error ? error.message : 'Application startup failed.',
  );
  process.exitCode = 1;
});
