import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { isAllowedOrigin, parseAllowedOrigins } from './config/cors-origins.js';
import { assertJwtSecret } from './config/jwt-secret.js';
import { parseTrustedProxySetting } from './config/trusted-proxy.js';
import { createTrustedOriginMiddleware } from './config/trusted-origin.js';

function loadEnvFileIfPresent(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) {
    return;
  }
  process.loadEnvFile(envPath);
}

function getAllowedOrigins(): Set<string> {
  return parseAllowedOrigins(process.env.CORS_ORIGINS, process.env.NODE_ENV);
}

async function bootstrap() {
  loadEnvFileIfPresent();
  assertJwtSecret();
  const trustedProxySetting = parseTrustedProxySetting(process.env.TRUST_PROXY);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();
  app.set('trust proxy', trustedProxySetting);
  app.disable('x-powered-by');
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'private, no-store, max-age=0');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(cookieParser());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
    }),
  );

  const allowedOrigins = getAllowedOrigins();

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => {
      callback(null, !origin || isAllowedOrigin(origin, allowedOrigins));
    },
    credentials: true,
    exposedHeaders: ['Retry-After'],
  });

  app.use(createTrustedOriginMiddleware(allowedOrigins));

  const config = new DocumentBuilder()
    .setTitle('Atlas API')
    .setDescription('Atlas Factory OS API')
    .setVersion('1.0')
    .build();

  if (process.env.NODE_ENV !== 'production') {
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  }

  await app.listen(3001);

  console.log('Atlas Backend running on http://localhost:3001');
}

bootstrap().catch((error: unknown) => {
  console.error('Atlas backend failed to start.', error);
  process.exitCode = 1;
});
