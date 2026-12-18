import { Controller, HttpCode, Inject, NotFoundException, Post, Req, UnauthorizedException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { AppConfig, CONFIG } from '../config';
import { Public } from '../common/decorators';
import { RunnerService } from '../runs/runner.service';

/**
 * Optional way to trigger due scrapers over HTTP, for a cron service or a host that
 * stays awake. The main schedule is the GitHub Actions workflow, which runs the
 * scrape CLI on GitHub's machine and needs no endpoint at all.
 */
@SkipThrottle()
@Controller('jobs')
export class JobsController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly runner: RunnerService,
  ) {}

  @Public()
  @HttpCode(200)
  @Post('run-due')
  async runDue(@Req() req: Request) {
    if (!this.config.jobSecret) throw new NotFoundException();
    const given = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
    const expected = Buffer.from(this.config.jobSecret);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UnauthorizedException();
    const runs = await this.runner.runDue({ max: 5, runner: 'cron' });
    return { ran: runs.length, runs };
  }
}
