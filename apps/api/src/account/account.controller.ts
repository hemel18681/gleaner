import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Post, Put, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service';
import { SessionsService } from '../auth/sessions.service';
import { Clock, CLOCK } from '../common/clock';
import { hashPassword, verifyPassword } from '../common/crypto';
import { AnyRole } from '../common/decorators';
import type { AppRequest, SessionUser } from '../common/request';
import { strictRateLimit } from '../common/throttle';
import { currencySchema, emailSchema, idParam, nameSchema, parse, passwordSchema, timeZoneSchema } from '../common/validation';
import { DB, Db } from '../db/db';
import { MailService } from '../mail/mail.service';

const profileInput = z.object({
  name: nameSchema,
  email: emailSchema,
  /** Needed only when the email changes, since the email is what you sign in with. */
  password: z.string().max(200).optional(),
});
const preferencesInput = z.object({
  timeZone: timeZoneSchema,
  currency: currencySchema,
  dateStyle: z.enum(['day', 'month']),
});
const passwordInput = z.object({ current: z.string().min(1, 'Required').max(200), next: passwordSchema });

/** Your own account: anyone signed in can change these, viewers included. */
@Controller('account')
export class AccountController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionsService,
    private readonly activity: ActivityService,
    private readonly mail: MailService,
  ) {}

  @AnyRole()
  @Get()
  async get(@Req() req: AppRequest) {
    const user = req.user!;
    const [row] = await this.db.query<{ created_at: Date }>('select created_at from users where id = $1', [user.id]);
    return { user, memberSince: row?.created_at ?? null, mail: this.mail.status() };
  }

  @AnyRole()
  @Put('profile')
  async profile(@Req() req: AppRequest, @Body() body: unknown) {
    const user = req.user!;
    const input = parse(profileInput, body);
    if (input.email !== user.email) {
      if (!input.password) throw new BadRequestException({ message: 'Some fields need attention', fields: { password: 'Enter your password to change your email' } });
      await this.checkPassword(user, input.password);
      const [taken] = await this.db.query('select 1 from users where email = $1 and id <> $2', [input.email, user.id]);
      if (taken) throw new BadRequestException({ message: 'Some fields need attention', fields: { email: 'Another account uses this email' } });
    }
    await this.db.query('update users set name = $2, email = $3 where id = $1', [user.id, input.name, input.email]);
    if (input.email !== user.email) await this.activity.log(user, { category: 'settings', action: 'changed their email', detail: `to ${input.email}` });
    return { user: { ...user, name: input.name, email: input.email } };
  }

  @AnyRole()
  @Put('preferences')
  async preferences(@Req() req: AppRequest, @Body() body: unknown) {
    const input = parse(preferencesInput, body);
    await this.db.query('update users set time_zone = $2, currency = $3, date_style = $4 where id = $1', [req.user!.id, input.timeZone, input.currency, input.dateStyle]);
    return { user: { ...req.user!, ...input } };
  }

  /** Changing the password signs you out everywhere else. */
  @AnyRole()
  @Post('password')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  async password(@Req() req: AppRequest, @Body() body: unknown) {
    const user = req.user!;
    const input = parse(passwordInput, body);
    await this.checkPassword(user, input.current, 'current');
    if (input.current === input.next) throw new BadRequestException({ message: 'Some fields need attention', fields: { next: 'Choose a password you are not using now' } });
    await this.db.query('update users set password_hash = $2 where id = $1', [user.id, await hashPassword(input.next)]);
    const signedOut = await this.sessions.revokeAll(user.id, req.sessionId);
    await this.activity.log(user, { category: 'settings', action: 'changed their password', detail: signedOut ? `signed out of ${signedOut} other ${signedOut === 1 ? 'session' : 'sessions'}` : null });
    return { signedOut };
  }

  @AnyRole()
  @Get('sessions')
  list(@Req() req: AppRequest) {
    return this.sessions.list(req.user!.id, req.sessionId);
  }

  @AnyRole()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(@Req() req: AppRequest, @Param('id') id: string) {
    const ok = await this.sessions.revokeById(req.user!.id, idParam(id, 'session'));
    if (!ok) throw new NotFoundException('That session has already ended');
  }

  @AnyRole()
  @Post('sessions/sign-out-others')
  @HttpCode(200)
  async signOutOthers(@Req() req: AppRequest) {
    const signedOut = await this.sessions.revokeAll(req.user!.id, req.sessionId);
    return { signedOut };
  }

  /** Hides the getting-started checklist on the overview, or shows it again. */
  @AnyRole()
  @Post('onboarding')
  @HttpCode(200)
  async onboarding(@Req() req: AppRequest, @Body() body: unknown) {
    const { hidden } = parse(z.object({ hidden: z.boolean() }), body);
    await this.db.query('update users set onboarding_hidden = $2 where id = $1', [req.user!.id, hidden]);
    return { hidden };
  }

  private async checkPassword(user: SessionUser, password: string, field = 'password') {
    const [row] = await this.db.query<{ password_hash: string }>('select password_hash from users where id = $1', [user.id]);
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      throw new BadRequestException({ message: 'Some fields need attention', fields: { [field]: 'That password is not right' } });
    }
  }
}
