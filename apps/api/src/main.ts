import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  configureApp(app);
  // Finish in-flight requests and close the database cleanly on SIGTERM/SIGINT (a deploy or restart) instead of cutting them off.
  app.enableShutdownHooks();

  const port = config.get<number>('port')!;
  const host = '0.0.0.0';
  await app.listen(port, host);

  console.log(`Medicore API listening on http://${host}:${port}/api`);
}
// One failed background promise must not take the whole server (and every tenant on it) down.
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
process.on('uncaughtException', (err) => console.error('Uncaught exception:', err));
void bootstrap();
