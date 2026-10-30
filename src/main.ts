import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import * as dns from 'node:dns';
import { AppModule } from './app.module';

async function bootstrap() {
  const configuredDnsServers = process.env.DNS_SERVERS?.split(',')
    .map((server) => server.trim())
    .filter(Boolean);

  if (configuredDnsServers && configuredDnsServers.length > 0) {
    dns.setServers(configuredDnsServers);
    console.log(`Using custom DNS servers: ${configuredDnsServers.join(', ')}`);
  }

  const app = await NestFactory.create(AppModule, {
    // Preserve exact request bytes for Meta X-Hub-Signature-256 verification.
    rawBody: true,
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

  // Enable CORS (Allow ALL origins properly)
  app.enableCors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, postman)
      if (!origin) {
        return callback(null, true);
      }

      // Reflect the request origin dynamically
      return callback(null, origin);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'Origin',
      'X-Requested-With',
      'X-Hub-Signature-256',
    ],
    exposedHeaders: ['Content-Disposition'],
    credentials: true, // keep true if using cookies / auth headers
  });

  await app.listen(process.env.PORT || 5100, '0.0.0.0');
}

bootstrap();
