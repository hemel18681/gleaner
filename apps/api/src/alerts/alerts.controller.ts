import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service';
import { Read } from '../common/decorators';
import type { AppRequest } from '../common/request';
import { strictRateLimit } from '../common/throttle';
import { emailSchema, idParam, nameSchema, parse, uuid } from '../common/validation';
import { AlertsService } from './alerts.service';

export const alertInput = z
  .object({
    name: nameSchema,
    scraperId: uuid.nullable().default(null),
    itemId: uuid.nullable().default(null),
    keyword: z
      .string()
      .trim()
      .max(60, 'Use at most 60 characters')
      .nullable()
      .default(null)
      .transform((v) => (v ? v : null)),
    kind: z.enum(['price_below', 'price_drop', 'new_item', 'back_in_stock', 'removed', 'run_problem']),
    threshold: z.number({ invalid_type_error: 'Enter a number' }).positive('Enter a number above 0').max(1_000_000_000).nullable().default(null),
    channel: z.enum(['webhook', 'email', 'log']).default('webhook'),
    webhookUrl: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .default(null)
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || /^https:\/\/[^\s]+$/i.test(v), 'Use the full https:// address Slack or Discord gave you'),
    email: emailSchema.nullable().default(null),
    enabled: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if ((v.kind === 'price_below' || v.kind === 'price_drop') && v.threshold === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['threshold'], message: v.kind === 'price_below' ? 'Enter a price' : 'Enter a percentage' });
    }
    if (v.kind === 'price_drop' && v.threshold !== null && v.threshold >= 100) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['threshold'], message: 'Use a percentage below 100' });
    }
    if (v.channel === 'email' && !v.email) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['email'], message: 'Enter the email address to send to' });
    }
    if (v.kind === 'run_problem' && (v.itemId || v.keyword)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['keyword'], message: 'Run problems are about the whole scraper, not one item' });
    }
  });

const describe = (enabled: boolean) => (enabled ? 'resumed the alert' : 'paused the alert');

@Controller('alerts')
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly activity: ActivityService,
  ) {}

  @Read()
  @Get()
  list(@Query('itemId') itemId?: string) {
    return this.alerts.list({ itemId: itemId ? parse(uuid, itemId) : undefined });
  }

  @Read()
  @Get('deliveries')
  deliveries(@Query() query: unknown) {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(100).default(10), before: z.coerce.number().int().positive().optional() }), query);
    return this.alerts.deliveries(q.limit, q.before);
  }

  @Post('deliveries/clear-tests')
  @HttpCode(200)
  async clearTests(@Req() req: AppRequest) {
    const r = await this.alerts.clearTests();
    if (r.removed) await this.activity.log(req.user, { category: 'alerts', action: 'cleared the test messages', detail: `${r.removed} removed` });
    return r;
  }

  @Delete('deliveries/:id')
  @HttpCode(204)
  async removeDelivery(@Param('id') id: string) {
    const n = Number(id);
    await this.alerts.removeDelivery(Number.isInteger(n) && n > 0 ? n : 0);
  }

  @Read()
  @Get(':id')
  get(@Param('id') id: string) {
    return this.alerts.get(idParam(id, 'alert'));
  }

  @Post()
  async create(@Req() req: AppRequest, @Body() body: unknown) {
    const alert = await this.alerts.create(parse(alertInput, body));
    await this.activity.log(req.user, { category: 'alerts', action: 'added the alert', targetType: 'alert', targetId: alert.id, targetName: alert.name });
    return alert;
  }

  @Put(':id')
  async update(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    const alert = await this.alerts.update(idParam(id, 'alert'), parse(alertInput, body));
    await this.activity.log(req.user, { category: 'alerts', action: 'edited the alert', targetType: 'alert', targetId: alert.id, targetName: alert.name });
    return alert;
  }

  @Post(':id/enabled')
  @HttpCode(200)
  async setEnabled(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    const alert = await this.alerts.setEnabled(idParam(id, 'alert'), parse(z.object({ enabled: z.boolean() }), body).enabled);
    await this.activity.log(req.user, { category: 'alerts', action: describe(alert.enabled), targetType: 'alert', targetId: alert.id, targetName: alert.name });
    return alert;
  }

  @Post(':id/test')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  test(@Param('id') id: string) {
    return this.alerts.test(idParam(id, 'alert'));
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: AppRequest, @Param('id') id: string) {
    const gone = await this.alerts.remove(idParam(id, 'alert'));
    await this.activity.log(req.user, { category: 'alerts', action: 'deleted the alert', targetType: 'alert', targetName: gone.name });
  }
}
