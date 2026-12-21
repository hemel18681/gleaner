import { Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service';
import { Read } from '../common/decorators';
import type { AppRequest } from '../common/request';
import { strictRateLimit } from '../common/throttle';
import { idParam, pageQuery, parse, timeZoneSchema, uuid } from '../common/validation';
import { DB, Db } from '../db/db';
import { RunnerService } from '../runs/runner.service';
import { DataService } from './data.service';

const itemQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'removed', 'all']).default('active'),
  sort: z.enum(['title', 'price', 'changed', 'first_seen', 'drop']).default('title'),
  dir: z.enum(['asc', 'desc']).default('asc'),
});

const KINDS = ['new', 'removed', 'returned', 'price_down', 'price_up', 'out_of_stock', 'back_in_stock', 'changed'] as const;
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/, 'Use a date such as 2026-12-21')
  .transform((v) => new Date(v.length === 10 ? `${v}T00:00:00Z` : v))
  .refine((d) => !Number.isNaN(d.getTime()), 'Not a real date');
const changeFilter = z.object({
  scraperId: uuid.optional(),
  runId: uuid.optional(),
  kind: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : []))
    .pipe(z.array(z.enum(KINDS))),
  q: z.string().trim().max(100).optional(),
  from: day.optional(),
  to: day.optional(),
});
const changeQuery = changeFilter.extend({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  count: z.enum(['true', 'false']).optional(),
});

const runQuery = pageQuery.extend({
  scraperId: uuid.optional(),
  status: z.enum(['running', 'succeeded', 'partial', 'failed', 'suspicious', 'stopped']).optional(),
  trigger: z.enum(['schedule', 'manual', 'seed']).optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
});
const format = z.enum(['csv', 'json']).default('csv');

/** Everything the dashboard reads. The reads are @Read, so the public demo can show them. */
@Controller()
export class DataController {
  constructor(
    private readonly data: DataService,
    private readonly runner: RunnerService,
    private readonly activity: ActivityService,
    @Inject(DB) private readonly db: Db,
  ) {}

  /** The viewer's time zone: the one they asked for, else their setting, else UTC. */
  private tz(req: AppRequest, asked?: string) {
    if (asked) return parse(timeZoneSchema, asked);
    return req.user?.timeZone ?? 'UTC';
  }

  private send(res: Response, file: { filename: string; type: string; body: string }) {
    res.setHeader('Content-Type', file.type);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  }

  @Read()
  @Get('overview')
  overview(@Req() req: AppRequest, @Query('tz') tz?: string) {
    return this.data.overview(this.tz(req, tz));
  }

  @Read()
  @Get('search')
  search(@Query('q') q?: string) {
    const text = parse(z.string().trim().min(1, 'Type something to search for').max(100), q ?? '');
    return this.data.search(text);
  }

  @Read()
  @Get('scrapers/:id/items')
  items(@Param('id') id: string, @Query() query: unknown) {
    return this.data.items(idParam(id, 'scraper'), parse(itemQuery, query));
  }

  @Read()
  @Get('scrapers/:id/series')
  series(@Req() req: AppRequest, @Param('id') id: string, @Query('days') days?: string, @Query('tz') tz?: string) {
    return this.data.series(idParam(id, 'scraper'), parse(z.coerce.number().int().min(1).max(90).default(30), days), this.tz(req, tz));
  }

  @Read()
  @Get('scrapers/:id/export')
  async export(@Req() req: AppRequest, @Param('id') id: string, @Query() query: unknown, @Res() res: Response) {
    const q = parse(z.object({ format, removed: z.enum(['true', 'false']).default('false') }), query);
    const file = await this.data.export(idParam(id, 'scraper'), q.format, q.removed === 'true');
    if (req.user) await this.activity.log(req.user, { category: 'exports', action: 'exported', targetType: 'scraper', targetId: id, targetName: file.name, detail: `Items, ${q.format.toUpperCase()} · ${file.count} rows` });
    this.send(res, file);
  }

  @Read()
  @Get('scrapers/:id/history')
  async history(@Req() req: AppRequest, @Param('id') id: string, @Query('format') f: string | undefined, @Res() res: Response) {
    const fmt = parse(format, f);
    const file = await this.data.exportHistory(idParam(id, 'scraper'), fmt);
    if (req.user) await this.activity.log(req.user, { category: 'exports', action: 'exported', targetType: 'scraper', targetId: id, targetName: file.name, detail: `Price history, ${fmt.toUpperCase()}` });
    this.send(res, file);
  }

  @Read()
  @Get('items/:id')
  item(@Param('id') id: string) {
    return this.data.item(idParam(id, 'item'));
  }

  @Read()
  @Get('runs')
  runs(@Query() query: unknown) {
    return this.data.runs(parse(runQuery, query));
  }

  @Read()
  @Get('runs/:id')
  run(@Param('id') id: string) {
    return this.data.run(idParam(id, 'run'));
  }

  /** Ends a running run after the page it is on. What it found so far is kept. */
  @Post('runs/:id/stop')
  @HttpCode(200)
  async stop(@Req() req: AppRequest, @Param('id') id: string) {
    const runId = idParam(id, 'run');
    const r = await this.runner.stop(runId);
    const [run] = await this.db.query<{ name: string }>('select s.name from runs r join scrapers s on s.id = r.scraper_id where r.id = $1', [runId]);
    await this.activity.log(req.user, { category: 'scrapers', action: 'stopped a run of', targetType: 'run', targetId: runId, targetName: run?.name });
    return r;
  }

  /** Runs the same scraper again now. */
  @Post('runs/:id/rerun')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  async rerun(@Req() req: AppRequest, @Param('id') id: string) {
    const [run] = await this.db.query<{ scraper_id: string; name: string }>('select r.scraper_id, s.name from runs r join scrapers s on s.id = r.scraper_id where r.id = $1', [idParam(id, 'run')]);
    if (!run) throw new NotFoundException('No such run');
    await this.activity.log(req.user, { category: 'scrapers', action: 'ran again', targetType: 'scraper', targetId: run.scraper_id, targetName: run.name });
    return this.runner.runNow(run.scraper_id, 'dashboard', 'manual', req.user?.id ?? null);
  }

  @Read()
  @Get('changes')
  changes(@Query() query: unknown) {
    const q = parse(changeQuery, query);
    return this.data.changes({ scraperId: q.scraperId, runId: q.runId, kinds: q.kind, q: q.q, from: q.from, to: q.to, before: q.before, limit: q.limit, count: q.count === 'true' });
  }

  @Read()
  @Get('changes/export')
  async exportChanges(@Req() req: AppRequest, @Query() query: unknown, @Res() res: Response) {
    const q = parse(changeFilter.extend({ format }), query);
    const file = await this.data.exportChanges({ scraperId: q.scraperId, runId: q.runId, kinds: q.kind, q: q.q, from: q.from, to: q.to }, q.format);
    if (req.user) await this.activity.log(req.user, { category: 'exports', action: 'exported', targetName: 'changes', detail: `${q.format.toUpperCase()} · ${file.count} rows` });
    this.send(res, file);
  }
}
