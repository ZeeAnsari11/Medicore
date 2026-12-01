import { NestFactory } from '@nestjs/core';
import type { IncomingMessage, ServerResponse } from 'http';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;

let listener: Promise<RequestListener> | undefined;

/** Builds the Nest app once per warm function instance; a failed boot is retried on the next request. */
function getListener(): Promise<RequestListener> {
  listener ??= (async () => {
    const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
    configureApp(app);
    await app.init();
    return app.getHttpAdapter().getInstance() as RequestListener;
  })().catch((err) => {
    listener = undefined;
    throw err;
  });
  return listener;
}

/** Vercel entry point (see api/index.js). Every request is handed to the same Express instance. */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  (await getListener())(req, res);
}
