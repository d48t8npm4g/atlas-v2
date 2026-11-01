import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { assertJwtSecret } from './config/jwt-secret.js';
import { AUTH_COOKIE_NAME } from './auth/auth-cookie.js';

function loadEnvFileIfPresent(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) {
    return;
  }
  process.loadEnvFile(envPath);
}

function getAllowedOrigins(): Set<string> {
  const configuredOrigins = process.env.CORS_ORIGINS?.trim();

  if (process.env.NODE_ENV === 'production' && !configuredOrigins) {
    throw new Error('CORS_ORIGINS must be configured in production.');
  }

  const origins = (configuredOrigins || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => new URL(origin).origin);

  if (origins.length === 0) {
    throw new Error('CORS_ORIGINS must contain at least one valid origin.');
  }

  return new Set(origins);
}

function isAllowedOrigin(origin: string, allowedOrigins: Set<string>): boolean {
  try {
    return allowedOrigins.has(new URL(origin).origin);
  } catch {
    return false;
  }
}

async function bootstrap() {
  loadEnvFileIfPresent();
  assertJwtSecret();

  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  const allowedOrigins = getAllowedOrigins();

  app.enableCors({
    origin: (origin, callback) => {
      callback(
        null,
        !origin || isAllowedOrigin(origin, allowedOrigins),
      );
    },
    credentials: true,
  });

  app.use((request: Request, response: Response, next: NextFunction) => {
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    const isLogin = request.method === 'POST' && request.path === '/auth/login';
    const hasSession = Boolean(request.cookies?.[AUTH_COOKIE_NAME]);

    if (!isMutation || (!isLogin && !hasSession)) {
      next();
      return;
    }

    const origin = request.get('origin');
    if (!origin || !isAllowedOrigin(origin, allowedOrigins)) {
      response.status(403).json({ message: 'Untrusted request origin.' });
      return;
    }

    next();
  });

  const config = new DocumentBuilder()
    .setTitle('Atlas API')
    .setDescription('Atlas Factory OS API')
    .setVersion('1.0')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  await app.listen(3001);

  console.log('Atlas Backend running on http://localhost:3001');
}

bootstrap();
