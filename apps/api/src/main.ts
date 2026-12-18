import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { loadConfig } from './config';
import { loadLocalEnv } from './scripts/env';
import { createApp } from './setup';

async function bootstrap() {
  loadLocalEnv();
  const config = loadConfig();
  const app = await createApp(config);
  await app.listen(config.port);
  Logger.log(
    `API on http://localhost:${config.port}/api · demo shop ${config.demoShop ? `at ${config.apiUrl}/demo-shop` : 'off'} · timer ${config.runScheduler ? 'on' : 'off'}`,
    'Gleaner',
  );
}

bootstrap().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
