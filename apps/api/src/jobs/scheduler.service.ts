import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config';
import { ActivityService } from '../activity/activity.service';
import { RunnerService } from '../runs/runner.service';

/**
 * Timer inside the API for local development and always-on hosts. Free hosts put
 * the API to sleep, so production leans on the GitHub Actions schedule instead.
 * Both can run at once: each scraper is claimed by one runner at a time.
 */
@Injectable()
export class SchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Scheduler');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly runner: RunnerService,
    private readonly activity: ActivityService,
  ) {}
  private lastPrune = 0;

  onApplicationBootstrap() {
    if (!this.config.runScheduler) return;
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref();
    this.logger.log('Checking for due scrapers every minute');
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const runs = await this.runner.runDue({ max: 3, runner: 'api-timer' });
      for (const r of runs) this.logger.log(`${r.scraperName}: ${r.status}, ${r.itemsFound} items, ${r.itemsChanged} changed`);
      if (Date.now() - this.lastPrune > 86_400_000) {
        this.lastPrune = Date.now();
        await this.activity.prune();
      }
    } catch (err) {
      this.logger.error(err instanceof Error ? err.message : String(err));
    } finally {
      this.running = false;
    }
  }
}
