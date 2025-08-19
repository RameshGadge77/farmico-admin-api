import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: true,
    logger: ['error', 'warn'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      forbidNonWhitelisted: true,
    }),
  );

  // Enable garbage collection
  if (global.gc) {
    global.gc();
  }

  // Enable CORS with proper configuration
  app.enableCors({
    origin: ['http://localhost:3000', 'https://farmico-admin-ui.vercel.app'], // Local and production URLs
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], // Include OPTIONS for preflight
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true, // If you're using cookies/tokens
  });

  // Add proper validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  await app.listen(5000);
  console.log(`Server running on http://localhost:5000`);
}
bootstrap();
