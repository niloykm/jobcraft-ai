import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'path';
import { resolveBrandConfig } from '@jobcraft/shared';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

config({ path: resolve(process.cwd(), '../../.env') });
config({ path: resolve(process.cwd(), '.env') });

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
}

bootstrap().catch((err) => {
  const brand = resolveBrandConfig(process.env);
  console.error(`Failed to start ${brand.productName} API:`, err);
  process.exit(1);
});
