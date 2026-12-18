import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Clock, CLOCK } from '../common/clock';
import { AppConfig, CONFIG } from '../config';
import { DB, Db } from '../db/db';
import { SCRAPE_ENV, ScrapeEnv } from '../scraping/env';
import { assertPublicUrl } from '../scraping/url-guard';
import { AlertRule, ChangeForAlert, formatAlert, maskWebhook, matches, RunForAlert } from './format';

export interface AlertInput {
  name: string;
  scraperId: string | null;
  kind: AlertRule['kind'];
  threshold: number | null;
  channel: AlertRule['channel'];
  webhookUrl: string | null;
  enabled: boolean;
}

@Injectable()
export class AlertsService {
  private readonly logger = new Logger('Alerts');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SCRAPE_ENV) private readonly env: ScrapeEnv,
  ) {}

  private present(rule: AlertRule & { scraper_name?: string | null; created_at?: Date }) {
    return {
      id: rule.id,
      name: rule.name,
      scraperId: rule.scraper_id,
      scraperName: rule.scraper_name ?? null,
      kind: rule.kind,
      threshold: rule.threshold,
      channel: rule.channel,
      webhook: maskWebhook(rule.webhook_url),
      enabled: rule.enabled,
    };
  }

  async list() {
    const rows = await this.db.query<AlertRule & { scraper_name: string | null }>(
      `select r.id, r.name, r.scraper_id, r.kind, r.threshold::float8 as threshold, r.channel, r.webhook_url, r.enabled, s.name as scraper_name
         from alert_rules r left join scrapers s on s.id = r.scraper_id
        order by r.created_at`,
    );
    return rows.map((r) => this.present(r));
  }

  async create(input: AlertInput) {
    if (input.channel === 'webhook') {
      await this.checkWebhook(input.webhookUrl).catch((err: Error) => {
        throw new BadRequestException({ message: 'Some fields need attention', fields: { webhookUrl: err.message } });
      });
    }
    const [row] = await this.db.query<AlertRule>(
      `insert into alert_rules (name, scraper_id, kind, threshold, channel, webhook_url, enabled)
       values ($1, $2, $3, $4, $5, $6, $7)
       returning id, name, scraper_id, kind, threshold::float8 as threshold, channel, webhook_url, enabled`,
      [input.name, input.scraperId, input.kind, input.threshold, input.channel, input.channel === 'webhook' ? input.webhookUrl : null, input.enabled],
    );
    return this.present(row);
  }

  async setEnabled(id: string, enabled: boolean) {
    const [row] = await this.db.query<AlertRule>(
      'update alert_rules set enabled = $2 where id = $1 returning id, name, scraper_id, kind, threshold::float8 as threshold, channel, webhook_url, enabled',
      [id, enabled],
    );
    if (!row) throw new NotFoundException('No such alert');
    return this.present(row);
  }

  async remove(id: string) {
    const rows = await this.db.query('delete from alert_rules where id = $1 returning id', [id]);
    if (!rows.length) throw new NotFoundException('No such alert');
  }

  async deliveries(limit = 50) {
    return this.db.query(
      `select d.id, d.at, d.status, d.matches, d.message, d.response_status as "responseStatus", d.error, d.run_id as "runId", r.name as "ruleName"
         from alert_deliveries d join alert_rules r on r.id = d.rule_id
        order by d.at desc, d.id desc limit $1`,
      [limit],
    );
  }

  /** Sends a sample message so people can check a webhook before relying on it. */
  async test(id: string) {
    const [rule] = await this.db.query<AlertRule>('select id, name, scraper_id, kind, threshold::float8 as threshold, channel, webhook_url, enabled from alert_rules where id = $1', [id]);
    if (!rule) throw new NotFoundException('No such alert');
    const text = `${this.config.bot.name} · test message for "${rule.name}". If you can read this, the alert works.`;
    return this.deliver(rule, null, 0, text);
  }

  /** Checks every enabled rule against one finished run. One message per rule, never one per change. */
  async evaluateRun(runId: string) {
    const [run] = await this.db.query<RunForAlert>(
      `select r.id, r.scraper_id, s.name as scraper_name, r.status, r.error, r.note
         from runs r join scrapers s on s.id = r.scraper_id where r.id = $1`,
      [runId],
    );
    if (!run) return [];
    const changes = await this.db.query<ChangeForAlert>(
      `select c.kind, i.title, i.url, i.price::float8 as price, i.currency, c.old_value, c.new_value, c.pct::float8 as pct
         from changes c join items i on i.id = c.item_id
        where c.run_id = $1 order by c.id`,
      [runId],
    );
    const rules = await this.db.query<AlertRule>(
      `select id, name, scraper_id, kind, threshold::float8 as threshold, channel, webhook_url, enabled
         from alert_rules where enabled and (scraper_id is null or scraper_id = $1)`,
      [run.scraper_id],
    );
    const sent = [];
    for (const rule of rules) {
      const found = matches(rule, run, changes);
      if (!found.length) continue;
      sent.push(await this.deliver(rule, run.id, found.length, formatAlert(rule, run, found, this.config.appUrl, this.config.bot.name)));
    }
    return sent;
  }

  private async checkWebhook(url: string | null) {
    if (!url) throw new Error('A webhook address is required');
    await assertPublicUrl(url, { httpsOnly: true, allowPrivate: this.config.bot.allowPrivate && !this.config.isProd, lookup: this.env.lookup });
  }

  private async deliver(rule: AlertRule, runId: string | null, count: number, text: string) {
    let status: 'sent' | 'failed' | 'logged' = 'logged';
    let responseStatus: number | null = null;
    let error: string | null = null;
    if (rule.channel === 'log') {
      this.logger.log(text);
    } else {
      try {
        await this.checkWebhook(rule.webhook_url);
        // Slack reads "text", Discord reads "content"; sending both works for either.
        const res = await (this.env.fetch ?? fetch)(rule.webhook_url!, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': this.config.bot.userAgent },
          body: JSON.stringify({ text, content: text }),
          redirect: 'manual',
          signal: AbortSignal.timeout(10_000),
        });
        responseStatus = res.status;
        await res.body?.cancel().catch(() => undefined);
        status = res.ok ? 'sent' : 'failed';
        if (!res.ok) error = `The webhook answered ${res.status}`;
      } catch (err) {
        status = 'failed';
        error = err instanceof Error ? err.message : String(err);
      }
    }
    const [row] = await this.db.query<{ id: number }>(
      `insert into alert_deliveries (rule_id, run_id, at, status, matches, message, response_status, error)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [rule.id, runId, this.clock.now(), status, count, text, responseStatus, error],
    );
    return { id: row.id, status, responseStatus, error, message: text };
  }
}
