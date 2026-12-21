import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service';
import { Read } from '../common/decorators';
import type { AppRequest } from '../common/request';
import { strictRateLimit } from '../common/throttle';
import { idParam, parse } from '../common/validation';
import { RunnerService } from '../runs/runner.service';
import { previewInput, scraperInput, ScrapersService } from './scrapers.service';

@Controller('scrapers')
export class ScrapersController {
  constructor(
    private readonly scrapers: ScrapersService,
    private readonly runner: RunnerService,
    private readonly activity: ActivityService,
  ) {}

  @Read()
  @Get()
  list() {
    return this.scrapers.list();
  }

  @Read()
  @Get(':id')
  get(@Param('id') id: string) {
    return this.scrapers.get(idParam(id, 'scraper'));
  }

  @Post()
  async create(@Req() req: AppRequest, @Body() body: unknown) {
    const s = await this.scrapers.create(parse(scraperInput, body));
    await this.activity.log(req.user, { category: 'scrapers', action: 'created the scraper', targetType: 'scraper', targetId: s.id, targetName: s.name });
    return s;
  }

  @Put(':id')
  async update(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    const s = await this.scrapers.update(idParam(id, 'scraper'), parse(scraperInput, body));
    const detail = s.rematch
      ? `key field: ${s.rematch.from} → ${s.rematch.to} · items re-matched, history kept for ${s.rematch.kept} of ${s.rematch.total}`
      : null;
    await this.activity.log(req.user, { category: 'scrapers', action: 'changed the recipe of', targetType: 'scraper', targetId: s.id, targetName: s.name, detail });
    return s;
  }

  @Post(':id/enabled')
  @HttpCode(200)
  async setEnabled(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    const s = await this.scrapers.setEnabled(idParam(id, 'scraper'), parse(z.object({ enabled: z.boolean() }), body).enabled);
    await this.activity.log(req.user, { category: 'scrapers', action: s.enabled ? 'turned on the schedule of' : 'turned off the schedule of', targetType: 'scraper', targetId: s.id, targetName: s.name });
    return s;
  }

  @Post(':id/duplicate')
  async duplicate(@Req() req: AppRequest, @Param('id') id: string) {
    const s = await this.scrapers.duplicate(idParam(id, 'scraper'));
    await this.activity.log(req.user, { category: 'scrapers', action: 'duplicated a scraper as', targetType: 'scraper', targetId: s.id, targetName: s.name });
    return s;
  }

  @Read()
  @Get(':id/recipe')
  async recipe(@Req() req: AppRequest, @Param('id') id: string, @Res() res: Response) {
    const file = await this.scrapers.exportRecipe(idParam(id, 'scraper'));
    if (req.user) await this.activity.log(req.user, { category: 'exports', action: 'exported the recipe of', targetType: 'scraper', targetId: id, targetName: file.name });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: AppRequest, @Param('id') id: string) {
    const gone = await this.scrapers.remove(idParam(id, 'scraper'));
    await this.activity.log(req.user, { category: 'scrapers', action: 'deleted the scraper', targetType: 'scraper', targetName: gone.name });
  }

  /** Runs the scraper now and waits for it (a few seconds for a small site). */
  @Post(':id/run')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  run(@Req() req: AppRequest, @Param('id') id: string) {
    return this.runner.runNow(idParam(id, 'scraper'), 'dashboard', 'manual', req.user?.id ?? null);
  }

  @Post('preview')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  preview(@Body() body: unknown) {
    return this.scrapers.preview(parse(previewInput, body));
  }
}
