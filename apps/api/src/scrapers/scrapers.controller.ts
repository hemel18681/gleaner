import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Read } from '../common/decorators';
import { strictRateLimit } from '../common/throttle';
import { parse, uuid } from '../common/validation';
import { RunnerService } from '../runs/runner.service';
import { previewInput, scraperInput, ScrapersService } from './scrapers.service';

@Controller('scrapers')
export class ScrapersController {
  constructor(
    private readonly scrapers: ScrapersService,
    private readonly runner: RunnerService,
  ) {}

  @Read()
  @Get()
  list() {
    return this.scrapers.list();
  }

  @Read()
  @Get(':id')
  get(@Param('id') id: string) {
    return this.scrapers.get(parse(uuid, id));
  }

  @Post()
  create(@Body() body: unknown) {
    return this.scrapers.create(parse(scraperInput, body));
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: unknown) {
    return this.scrapers.update(parse(uuid, id), parse(scraperInput, body));
  }

  @Post(':id/enabled')
  @HttpCode(200)
  setEnabled(@Param('id') id: string, @Body() body: unknown) {
    return this.scrapers.setEnabled(parse(uuid, id), parse(z.object({ enabled: z.boolean() }), body).enabled);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.scrapers.remove(parse(uuid, id));
  }

  /** Runs the scraper now and waits for it (a few seconds for a small site). */
  @Post(':id/run')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  run(@Param('id') id: string) {
    return this.runner.runNow(parse(uuid, id), 'dashboard');
  }

  @Post('preview')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  preview(@Body() body: unknown) {
    return this.scrapers.preview(parse(previewInput, body));
  }
}
