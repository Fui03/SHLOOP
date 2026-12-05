import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const envFile = new URL('../../.env', import.meta.url);
  if (existsSync(envFile)) loadEnvFile(envFile);

  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors();
  const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Shloop API').build());
  SwaggerModule.setup('api/docs', app, doc);
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`Shloop API on http://localhost:${port}/api (docs: /api/docs)`);
}
await bootstrap();
