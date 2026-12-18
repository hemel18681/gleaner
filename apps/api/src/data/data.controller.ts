import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Read } from '../common/decorators';
import { pageQuery, parse, uuid } from '../common/validation';
import { DataService } from './data.service';

const itemQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'removed', 'all']).default('active'),
  sort: z.enum(['title', 'price', 'changed', 'first_seen']).default('title'),
  dir: z.enum(['asc', 'desc']).default('asc'),
});

const KINDS = ['new', 'removed', 'returned', 'price_down', 'price_up', 'out_of_stock', 'back_in_stock', 'changed'] as const;
const changeQuery = z.object({
  scraperId: uuid.optional(),
  runId: uuid.optional(),
  kind: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : []))
    .pipe(z.array(z.enum(KINDS))),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const runQuery = pageQuery.extend({
  scraperId: uuid.optional(),
  status: z.enum(['running', 'succeeded', 'partial', 'failed', 'suspicious']).optional(),
});

/** Everything the dashboard reads. All routes are @Read, so the public demo can show them. */
@Controller()
export class DataController {
  constructor(private readonly data: DataService) {}

  @Read()
  @Get('overview')
  overview() {
    return this.data.overview();
  }

  @Read()
  @Get('scrapers/:id/items')
  items(@Param('id') id: string, @Query() query: unknown) {
    return this.data.items(parse(uuid, id), parse(itemQuery, query));
  }

  @Read()
  @Get('scrapers/:id/series')
  series(@Param('id') id: string, @Query('days') days?: string) {
    return this.data.series(parse(uuid, id), parse(z.coerce.number().int().min(1).max(90).default(30), days));
  }

  @Read()
  @Get('scrapers/:id/export')
  async export(@Param('id') id: string, @Query() query: unknown, @Res() res: Response) {
    const q = parse(z.object({ format: z.enum(['csv', 'json']).default('csv'), removed: z.enum(['true', 'false']).default('false') }), query);
    const file = await this.data.export(parse(uuid, id), q.format, q.removed === 'true');
    res.setHeader('Content-Type', file.type);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  }

  @Read()
  @Get('items/:id')
  item(@Param('id') id: string) {
    return this.data.item(parse(uuid, id));
  }

  @Read()
  @Get('runs')
  runs(@Query() query: unknown) {
    return this.data.runs(parse(runQuery, query));
  }

  @Read()
  @Get('runs/:id')
  run(@Param('id') id: string) {
    return this.data.run(parse(uuid, id));
  }

  @Read()
  @Get('changes')
  changes(@Query() query: unknown) {
    const q = parse(changeQuery, query);
    return this.data.changes({ scraperId: q.scraperId, runId: q.runId, kinds: q.kind, before: q.before, limit: q.limit });
  }
}
