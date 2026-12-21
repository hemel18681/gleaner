import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountController } from './account/account.controller';
import { ActivityController } from './activity/activity.controller';
import { ActivityService } from './activity/activity.service';
import { AlertsController } from './alerts/alerts.controller';
import { AlertsService } from './alerts/alerts.service';
import { AuthController } from './auth/auth.controller';
import { SessionsService } from './auth/sessions.service';
import { Clock, CLOCK, systemClock } from './common/clock';
import { AuthGuard } from './common/guards';
import { defaultRateLimit } from './common/throttle';
import { AppConfig, CONFIG } from './config';
import { DataController } from './data/data.controller';
import { DataService } from './data/data.service';
import { DbModule } from './db/db.module';
import { DemoShopController } from './demo/demo-shop.controller';
import { HealthController } from './health.controller';
import { MailService } from './mail/mail.service';
import { TeamController } from './team/team.controller';
import { JobsController } from './jobs/jobs.controller';
import { SchedulerService } from './jobs/scheduler.service';
import { RunnerService } from './runs/runner.service';
import { ScrapersController } from './scrapers/scrapers.controller';
import { ScrapersService } from './scrapers/scrapers.service';
import { SCRAPE_ENV, ScrapeEnv } from './scraping/env';

/**
 * One module for the whole API: it is small enough that feature modules would only add
 * ceremony. Tests pass their own clock and a fake web (SCRAPE_ENV) so nothing goes online.
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig, overrides: { clock?: Clock; scrapeEnv?: ScrapeEnv } = {}): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        // Per-IP limits kept in memory: fine for one instance.
        ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: defaultRateLimit }] }),
        DbModule,
      ],
      controllers: [
        HealthController,
        AuthController,
        AccountController,
        TeamController,
        ActivityController,
        ScrapersController,
        DataController,
        AlertsController,
        JobsController,
        DemoShopController,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: CLOCK, useValue: overrides.clock ?? systemClock },
        { provide: SCRAPE_ENV, useValue: overrides.scrapeEnv ?? {} },
        SessionsService,
        MailService,
        ActivityService,
        AlertsService,
        RunnerService,
        ScrapersService,
        DataService,
        SchedulerService,
        // Order matters: rate limit first, then who you are.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [CONFIG, CLOCK, SCRAPE_ENV, RunnerService, AlertsService, SessionsService, MailService, ActivityService],
    };
  }
}
