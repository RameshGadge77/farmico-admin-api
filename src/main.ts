import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Enable CORS with proper configuration
  app.enableCors({
    origin: 'http://localhost:3000', // Your Next.js frontend URL
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], // Include OPTIONS for preflight
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true, // If you're using cookies/tokens
  });

  await app.listen(5000);
  console.log(`Server running on http://localhost:5000`);
}
bootstrap();
