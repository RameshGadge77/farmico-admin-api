// import { NestFactory } from '@nestjs/core';
// import { ValidationPipe } from '@nestjs/common';
// import { AppModule } from './app.module';

// async function bootstrap() {
//   const app = await NestFactory.create(AppModule, {
//     bodyParser: true,
//     logger: ['error', 'warn'],
//   });

//   app.useGlobalPipes(
//     new ValidationPipe({
//       whitelist: true,
//       transform: true,
//       transformOptions: { enableImplicitConversion: true },
//       forbidNonWhitelisted: true,
//     }),
//   );

//   // Enable garbage collection
//   if (global.gc) {
//     global.gc();
//   }

//   // Enable CORS with proper configuration
//   app.enableCors({
//     // origin: [
//     //   'http://localhost:3000',
//     //   'http://localhost:3001',
//     //   'http://localhost:3002',
//     //   'https://farmico-admin-ui.vercel.app',
//     //   'https://farmico.blokminers.io',
//     //   'http://localhost:8081',
//     // ],
//     // Local and production URLs
//     origin: '*',
//     methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'], // Include OPTIONS for preflight
//     allowedHeaders: [
//       'Content-Type',
//       'Authorization',
//       'Accept',
//       'Origin',
//       'X-Requested-With',
//     ],
//     exposedHeaders: ['Content-Disposition'],
//     credentials: true, // If you're using cookies/tokens
//   });
//   // app.enableCors();

//   await app.listen(5000, '0.0.0.0');
//   console.log(`Server running on http://localhost:5000`);
// }
// bootstrap();

// // async function bootstrap() {
// //   const app = await NestFactory.create(AppModule);
// //   app.enableCors(); // dev friendly
// //   await app.listen(3000, '0.0.0.0'); // bind to all interfaces
// // }
// // bootstrap();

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
    ],
    exposedHeaders: ['Content-Disposition'],
    credentials: true, // keep true if using cookies / auth headers
  });

  await app.listen(5000, '0.0.0.0');
  console.log(`Server running on http://localhost:5000`);
}

bootstrap();


