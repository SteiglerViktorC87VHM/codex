import { NestFactory } from '@nestjs/core';
import type { IncomingMessage } from 'node:http';
import type { Request, Response, NextFunction } from 'express';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // <-- EZ AZ ÚJ KULCSFONTOSSÁGÚ SOR A STRIPE MIATT!
  });

  const trustedProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isSafeInteger(trustedProxyHops) || trustedProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.');
  }
  if (trustedProxyHops > 0) app.set('trust proxy', trustedProxyHops);
  const frontendOrigin = new URL(process.env.FRONTEND_URL ?? 'http://localhost:3001').origin;
  app.enableCors({
    origin: (origin, callback) => callback(null, origin === frontendOrigin),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });


  app.disable('x-powered-by');
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  const swaggerEnabled = process.env.SWAGGER_ENABLED === 'true' ||
    (process.env.NODE_ENV !== 'production' && process.env.SWAGGER_ENABLED !== 'false');
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('Modular E-commerce API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
  }));


  // Builder settings and components can contain embedded media.
  const isJson = (req: IncomingMessage) =>
    /^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '');
  const isBuilderWrite = (req: IncomingMessage) => {
    const path = (req.url ?? '').split('?', 1)[0].replace(/\/$/, '');
    return (
      (req.method === 'PATCH' && /^\/(store|page|component)\/[^/]+$/.test(path)) ||
      (req.method === 'POST' && /^\/(page|component)$/.test(path)) ||
      (req.method === 'PUT' && /^\/component\/(?:page\/[^/]+\/sync|store\/[^/]+\/builder)$/.test(path))
    );
  };
  app.useBodyParser('json', { limit: '50mb', type: req => isJson(req) && isBuilderWrite(req) });
  app.useBodyParser('json', { limit: '1mb', type: req => isJson(req) && !isBuilderWrite(req) });
  app.useBodyParser('urlencoded', { extended: true, limit: '100kb' });

  await app.listen(process.env.PORT ?? 3000);
  console.log('--- A BACKEND ELINDULT ÉS AZ ADATBÁZIS FELÉPÜLT! ---');
}
bootstrap();
