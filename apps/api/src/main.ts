import 'reflect-metadata';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { formatAuthEnvStartupSummary, resolveBrandConfig } from '@jobcraft/shared';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { parse as parseDotenv } from 'dotenv';
import { AppModule } from './app.module';

function loadApiEnvFiles(): void {
  const apiRoot = resolve(__dirname, '..');
  const repoRoot = resolve(__dirname, '..', '..', '..');
  const candidates = Array.from(
    new Set([
      resolve(apiRoot, '.env.local'),
      resolve(apiRoot, '.env'),
      resolve(repoRoot, '.env.local'),
      resolve(repoRoot, '.env'),
    ])
  );

  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const parsed = parseDotenv(readFileSync(filePath, 'utf8'));
      for (const [key, value] of Object.entries(parsed)) {
        if (!value.trim()) continue;
        if (!process.env[key]?.trim()) {
          process.env[key] = value;
        }
      }
    } catch {
      // ignore unreadable env files
    }
  }
}

loadApiEnvFiles();

async function bootstrap(): Promise<void> {
  const brand = resolveBrandConfig(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useBodyParser('json', { limit: '10mb' });
  const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:3000';

  app.enableCors({
    origin: corsOrigin.split(',').map((origin) => origin.trim()),
    credentials: true,
  });

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    })
  );

  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  console.log(`${brand.productName} API running on http://localhost:${port}/api`);
  for (const line of formatAuthEnvStartupSummary(process.env, {
    runtime: 'api',
    defaultRedirectUri: `http://localhost:${port}/api/auth/google/callback`,
  })) {
    console.info(line);
  }
}

bootstrap().catch((err) => {
  const brand = resolveBrandConfig(process.env);
  console.error(`Failed to start ${brand.productName} API:`, err);
  process.exit(1);
});
