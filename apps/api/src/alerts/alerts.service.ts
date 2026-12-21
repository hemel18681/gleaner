import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Clock, CLOCK } from '../common/clock';
import { AppConfig, CONFIG } from '../config';
import { DB, Db } from '../db/db';
import { MailService } from '../mail/mail.service';
import { SCRAPE_ENV, ScrapeEnv } from '../scraping/env';
import { assertPublicUrl } from '../scraping/url-guard';
import { AlertRule, ChangeForAlert, formatAlert, maskWebhook, matches, RunForAlert } from './format';

export interface AlertInput {
  name: string;
  scraperId: string | null;
  itemId: string | null;
  keyword: string | null;
  kind: AlertRule['kind'];
  threshold: number | null;
  channel: AlertRule['channel'];
  webhookUrl: string | null;
  email: string | null;
  enabled: boolean;
}

type RuleRow = AlertRule & { scraper_name?: string | null; item_title?: string | null; currency?: string | null };

const COLUMNS = `r.id, r.name, r.scraper_id, r.item_id, r.keyword, r.kind, r.threshold::float8 as threshold, r.channel, r.webhook_url, r.email, r.enabled,
                 s.name as scraper_name, i.title as item_title, coalesce(i.currency, s.recipe->>'currency') as currency`;
const FROM = 'alert_rules r left join scrapers s on s.id = r.scraper_id left join items i on i.id = r.item_id';

const KIND_SUBJECT: Record<AlertRule['kind'], string> = {
  price_below: 'a price is under your limit',
  price_drop: 'a price dropped',
  new_item: 'something new appeared',
  back_in_stock: 'back in stock',
  removed: 'something disappeared',
  run_problem: 'a run needs a look',
};

@Injectable()
export class AlertsService {
  private readonly logger = new Logger('Alerts');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SCRAPE_ENV) private readonly env: ScrapeEnv,
    private readonly mail: MailService,
  ) {}

  private present(rule: RuleRow) {
    return {
      id: rule.id,
      name: rule.name,
      scraperId: rule.scraper_id,
      scraperName: rule.scraper_name ?? null,
      itemId: rule.item_id ?? null,
      itemTitle: rule.item_title ?? null,
      keyword: rule.keyword ?? null,
      kind: rule.kind,
      threshold: rule.threshold,
      currency: rule.currency ?? null,
      channel: rule.channel,
      webhook: maskWebhook(rule.webhook_url),
      email: rule.email ?? null,
      enabled: rule.enabled,
    };
  }

  async list(filter: { itemId?: string } = {}) {
    const rows = await this.db.query<RuleRow>(
      `select ${COLUMNS} from ${FROM} ${filter.itemId ? 'where r.item_id = $1' : ''} order by r.created_at`,
      filter.itemId ? [filter.itemId] : [],
    );
    return rows.map((r) => this.present(r));
  }

  async get(id: string) {
    const [row] = await this.db.query<RuleRow>(`select ${COLUMNS} from ${FROM} where r.id = $1`, [id]);
    if (!row) throw new NotFoundException('No such alert');
    return this.present(row);
  }

  private async check(input: AlertInput, existing?: { webhook_url: string | null }) {
    if (input.channel === 'webhook' && input.webhookUrl) {
      await this.checkWebhook(input.webhookUrl).catch((err: Error) => {
        throw new BadRequestException({ message: 'Some fields need attention', fields: { webhookUrl: err.message } });
      });
    }
    if (input.channel === 'webhook' && !input.webhookUrl && !existing?.webhook_url) {
      throw new BadRequestException({ message: 'Some fields need attention', fields: { webhookUrl: 'Paste the Slack or Discord webhook address' } });
    }
    if (input.itemId) {
      const [item] = await this.db.query<{ scraper_id: string }>('select scraper_id from items where id = $1', [input.itemId]);
      if (!item) throw new BadRequestException({ message: 'Some fields need attention', fields: { itemId: 'That item no longer exists' } });
      input.scraperId = item.scraper_id;
    }
  }

  async create(input: AlertInput) {
    await this.check(input);
    const now = this.clock.now();
    const [row] = await this.db.query<{ id: string }>(
      `insert into alert_rules (name, scraper_id, item_id, keyword, kind, threshold, channel, webhook_url, email, enabled, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) returning id`,
      [
        input.name,
        input.scraperId,
        input.itemId,
        input.keyword,
        input.kind,
        input.threshold,
        input.channel,
        input.channel === 'webhook' ? input.webhookUrl : null,
        input.channel === 'email' ? input.email : null,
        input.enabled,
        now,
      ],
    );
    return this.get(row.id);
  }

  /** Editing keeps the saved webhook address when the form leaves it empty, since the dashboard never shows it in full. */
  async update(id: string, input: AlertInput) {
    const [existing] = await this.db.query<{ webhook_url: string | null }>('select webhook_url from alert_rules where id = $1', [id]);
    if (!existing) throw new NotFoundException('No such alert');
    await this.check(input, existing);
    await this.db.query(
      `update alert_rules set name = $2, scraper_id = $3, item_id = $4, keyword = $5, kind = $6, threshold = $7, channel = $8,
              webhook_url = $9, email = $10, enabled = $11, updated_at = $12 where id = $1`,
      [
        id,
        input.name,
        input.scraperId,
        input.itemId,
        input.keyword,
        input.kind,
        input.threshold,
        input.channel,
        input.channel === 'webhook' ? (input.webhookUrl ?? existing.webhook_url) : null,
        input.channel === 'email' ? input.email : null,
        input.enabled,
        this.clock.now(),
      ],
    );
    return this.get(id);
  }

  async setEnabled(id: string, enabled: boolean) {
    const rows = await this.db.query('update alert_rules set enabled = $2, updated_at = $3 where id = $1 returning id', [id, enabled, this.clock.now()]);
    if (!rows.length) throw new NotFoundException('No such alert');
    return this.get(id);
  }

  async remove(id: string) {
    const rows = await this.db.query<{ name: string }>('delete from alert_rules where id = $1 returning name', [id]);
    if (!rows.length) throw new NotFoundException('No such alert');
    return rows[0];
  }

  async deliveries(limit = 10, before?: number) {
    const rows = await this.db.query<{ id: number }>(
      `select d.id, d.at, d.status, d.matches, d.message, d.response_status as "responseStatus", d.error, d.run_id as "runId", d.test,
              r.name as "ruleName", r.id as "ruleId"
         from alert_deliveries d join alert_rules r on r.id = d.rule_id
        ${before ? 'where d.id < $2' : ''}
        order by d.id desc limit $1`,
      before ? [limit + 1, before] : [limit + 1],
    );
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    return { deliveries: page, nextBefore: more ? page[page.length - 1].id : null };
  }

  async removeDelivery(id: number) {
    const rows = await this.db.query('delete from alert_deliveries where id = $1 returning id', [id]);
    if (!rows.length) throw new NotFoundException('That message is no longer in the list');
  }

  /** Clears the messages sent with the Test button, which say nothing about real runs. */
  async clearTests() {
    const rows = await this.db.query('delete from alert_deliveries where test returning id');
    return { removed: rows.length };
  }

  /** Sends a sample message so people can check a webhook or email before relying on it. */
  async test(id: string) {
    const [rule] = await this.db.query<RuleRow>(`select ${COLUMNS} from ${FROM} where r.id = $1`, [id]);
    if (!rule) throw new NotFoundException('No such alert');
    const text = `${this.config.bot.name} · test message for "${rule.name}". If you can read this, the alert works.`;
    return this.deliver(rule, null, 0, text, true);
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
      `select c.item_id, c.kind, i.title, i.url, i.price::float8 as price, coalesce(i.currency, s.recipe->>'currency') as currency,
              c.old_value, c.new_value, c.pct::float8 as pct
         from changes c join items i on i.id = c.item_id join scrapers s on s.id = c.scraper_id
        where c.run_id = $1 order by c.id`,
      [runId],
    );
    const rules = await this.db.query<RuleRow>(
      `select ${COLUMNS} from ${FROM} where r.enabled and (r.scraper_id is null or r.scraper_id = $1)`,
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

  private async deliver(rule: RuleRow, runId: string | null, count: number, text: string, test = false) {
    let status: 'sent' | 'failed' | 'logged' | 'emailed' = 'logged';
    let responseStatus: number | null = null;
    let error: string | null = null;
    if (rule.channel === 'log') {
      this.logger.log(text);
    } else if (rule.channel === 'email') {
      const subject = test ? `Test: ${rule.name}` : `${run(rule)}: ${KIND_SUBJECT[rule.kind]}`;
      const result = await this.mail.send({ to: rule.email!, subject, text });
      if (result.status === 'sent') status = 'emailed';
      else if (result.status === 'failed') {
        status = 'failed';
        error = result.error;
      } else {
        status = 'logged';
        error = 'No email server is set up (SMTP_URL), so this was written to the alert log instead.';
      }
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
        if (!res.ok) error = webhookAnswer(rule.webhook_url!, res.status);
      } catch (err) {
        status = 'failed';
        error = webhookError(rule.webhook_url, err);
      }
    }
    const [row] = await this.db.query<{ id: number }>(
      `insert into alert_deliveries (rule_id, run_id, at, status, matches, message, response_status, error, test)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [rule.id, runId, this.clock.now(), status, count, text, responseStatus, error, test],
    );
    return { id: row.id, status, responseStatus, error, message: text };
  }
}

function run(rule: RuleRow) {
  return rule.scraper_name ?? 'Gleaner';
}

function service(url: string) {
  try {
    const host = new URL(url).host;
    if (host.endsWith('slack.com')) return 'Slack';
    if (host.endsWith('discord.com') || host.endsWith('discordapp.com')) return 'Discord';
    return host;
  } catch {
    return 'The webhook';
  }
}

/** Turns an HTTP answer into what to do about it. */
export function webhookAnswer(url: string, status: number): string {
  const who = service(url);
  if (status === 404 || status === 410) return `${who} answered ${status}: the webhook address no longer exists. Paste a new one in Edit.`;
  if (status === 401 || status === 403) return `${who} answered ${status}: it no longer accepts messages from this address. Make a new webhook and paste it in Edit.`;
  if (status === 429) return `${who} answered 429: too many messages for now. The next run will try again.`;
  if (status >= 300 && status < 400) return `${who} answered ${status}, a redirect. Use the webhook address itself, not a link to it.`;
  if (status >= 500) return `${who} answered ${status}: a problem on their side. The next run will try again.`;
  return `${who} answered ${status}.`;
}

/** "fetch failed" says nothing; the cause underneath usually does. */
export function webhookError(url: string | null, err: unknown): string {
  const host = (() => {
    try {
      return new URL(url ?? '').host;
    } catch {
      return 'the webhook';
    }
  })();
  const e = err as { name?: string; message?: string; code?: string; cause?: { code?: string; message?: string } };
  const code = e.cause?.code ?? e.code;
  if (e.name === 'TimeoutError' || e.name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') return `${host} did not answer within 10 seconds.`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `Couldn't find ${host}. Check the address for a typo.`;
  if (code === 'ECONNREFUSED') return `Couldn't connect to ${host} (the connection was refused).`;
  if (code === 'ECONNRESET') return `${host} closed the connection before answering.`;
  if (code && /CERT|SSL|TLS/i.test(code)) return `${host} has a security certificate problem, so nothing was sent.`;
  const message = e.message && e.message !== 'fetch failed' ? e.message : (e.cause?.message ?? 'the request failed');
  return `Couldn't reach ${host}: ${message}`;
}
