/**
 * Runs scrapers from the command line. This is what the GitHub Actions schedule calls:
 * the scraping happens on GitHub's machine and writes straight to the database, so the
 * API can sleep on a free host and the schedule still runs.
 *
 *   npm run scrape -- --due          every enabled scraper whose time has come (default)
 *   npm run scrape -- --id <uuid>    one scraper now, due or not
 *   npm run scrape -- --all          every enabled scraper now
 *
 * Exits with 1 when a run failed, so the workflow shows red and GitHub emails you.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { parseArgs } from 'node:util';
import { AppModule } from '../app.module';
import { loadConfig } from '../config';
import { DB, Db } from '../db/db';
import { RunnerService, RunSummary } from '../runs/runner.service';
import { loadLocalEnv } from './env';

async function main() {
  loadLocalEnv();
  const { values } = parseArgs({
    options: { due: { type: 'boolean' }, all: { type: 'boolean' }, id: { type: 'string' }, max: { type: 'string' } },
  });
  const config = loadConfig({ ...process.env, RUN_SCHEDULER: 'false' });
  const runnerName = process.env.GITHUB_ACTIONS ? `github-actions#${process.env.GITHUB_RUN_ID ?? ''}` : 'cli';
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(config), { logger: ['error', 'warn', 'log'] });
  const runner = app.get(RunnerService);
  let results: RunSummary[] = [];
  try {
    if (values.id) {
      results = [await runner.runNow(values.id, runnerName)];
    } else if (values.all) {
      const db = app.get<Db>(DB);
      const ids = await db.query<{ id: string }>('select id from scrapers where enabled order by name');
      for (const { id } of ids) results.push(await runner.runNow(id, runnerName));
    } else {
      results = await runner.runDue({ max: values.max ? Number(values.max) : 10, runner: runnerName });
    }
  } finally {
    await app.close();
  }
  if (!results.length) console.log('Nothing was due.');
  for (const r of results) {
    console.log(
      `${r.scraperName}: ${r.status} · ${r.pagesFetched} pages · ${r.itemsFound} items (${r.itemsNew} new, ${r.itemsChanged} changed, ${r.itemsRemoved} gone)${r.error ? ` · ${r.error}` : ''}`,
    );
  }
  if (results.some((r) => r.status === 'failed')) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
