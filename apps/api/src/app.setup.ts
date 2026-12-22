import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import compression from 'compression';
import { pdfAccentMiddleware } from './common/pdf/pdf-accent';

/** Global prefix, validation and CORS shared by the long-running server (main.ts) and the Vercel function. */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);

  // Gzip JSON responses: lists and reports shrink a lot, which matters with many tenants sharing the bandwidth.
  app.use(compression());
  app.use(pdfAccentMiddleware);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.enableCors({
    origin: config.get<string[]>('corsOrigins'),
    credentials: true,
    // Browsers reuse a preflight answer for this long instead of sending an OPTIONS round trip before every request.
    maxAge: 7200,
  });
}
