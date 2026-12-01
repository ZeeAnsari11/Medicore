import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  configureApp(app);

  const port = config.get<number>('port')!;
  const host = '0.0.0.0';
  await app.listen(port, host);

  console.log(`Medicore API listening on http://${host}:${port}/api`);
}
void bootstrap();
