import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Read } from '../common/decorators';
import { strictRateLimit } from '../common/throttle';
import { nameSchema, parse, uuid } from '../common/validation';
import { AlertsService } from './alerts.service';

const alertInput = z
  .object({
    name: nameSchema,
    scraperId: uuid.nullable().default(null),
    kind: z.enum(['price_below', 'price_drop', 'new_item', 'back_in_stock', 'removed', 'run_problem']),
    threshold: z.number().positive().max(1_000_000_000).nullable().default(null),
    channel: z.enum(['webhook', 'log']).default('webhook'),
    webhookUrl: z.string().trim().url('Enter a full https address').max(500).nullable().default(null),
    enabled: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if ((v.kind === 'price_below' || v.kind === 'price_drop') && v.threshold === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['threshold'], message: v.kind === 'price_below' ? 'Enter a price' : 'Enter a percentage' });
    }
    if (v.kind === 'price_drop' && v.threshold !== null && v.threshold >= 100) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['threshold'], message: 'Use a percentage below 100' });
    }
    if (v.channel === 'webhook' && !v.webhookUrl) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['webhookUrl'], message: 'Paste the Slack or Discord webhook address' });
    }
  });

@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Read()
  @Get()
  list() {
    return this.alerts.list();
  }

  @Read()
  @Get('deliveries')
  deliveries() {
    return this.alerts.deliveries(50);
  }

  @Post()
  create(@Body() body: unknown) {
    return this.alerts.create(parse(alertInput, body));
  }

  @Post(':id/enabled')
  @HttpCode(200)
  setEnabled(@Param('id') id: string, @Body() body: unknown) {
    return this.alerts.setEnabled(parse(uuid, id), parse(z.object({ enabled: z.boolean() }), body).enabled);
  }

  @Post(':id/test')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  test(@Param('id') id: string) {
    return this.alerts.test(parse(uuid, id));
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.alerts.remove(parse(uuid, id));
  }
}
