import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AnyRole } from '../common/decorators';
import type { AppRequest } from '../common/request';
import { parse, uuid } from '../common/validation';
import { ActivityService } from './activity.service';

const filter = z.object({
  userId: uuid.optional(),
  category: z.enum(['scrapers', 'alerts', 'team', 'sign_ins', 'exports', 'settings']).optional(),
  days: z.coerce.number().int().refine((d) => [1, 7, 30, 90].includes(d), 'Pick 1, 7, 30 or 90 days').default(7),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** The activity log names people, so it needs a sign-in even in the public demo. */
@Controller('activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @AnyRole()
  @Get()
  list(@Query() query: unknown) {
    return this.activity.list(parse(filter, query));
  }

  @AnyRole()
  @Get('export')
  async export(@Query() query: unknown, @Req() req: AppRequest, @Res() res: Response) {
    const f = parse(filter, query);
    const body = await this.activity.csv(f);
    await this.activity.log(req.user, { category: 'exports', action: 'exported', targetName: 'the activity log', detail: 'CSV' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gleaner-activity-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(body);
  }
}
