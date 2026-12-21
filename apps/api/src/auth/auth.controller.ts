import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service';
import { AppConfig, CONFIG } from '../config';
import { Clock, CLOCK } from '../common/clock';
import { getDummyHash, hashPassword, randomToken, sha256, verifyPassword } from '../common/crypto';
import { Public } from '../common/decorators';
import { deviceName, type AppRequest } from '../common/request';
import { strictRateLimit } from '../common/throttle';
import { emailSchema, nameSchema, parse, passwordSchema } from '../common/validation';
import { DB, Db } from '../db/db';
import { MailService } from '../mail/mail.service';
import { SessionsService, toSessionUser } from './sessions.service';

const signInSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Required').max(200) });
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, 'This link is not valid');
const RESET_MINUTES = 30;

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionsService,
    private readonly mail: MailService,
    private readonly activity: ActivityService,
  ) {}

  private async startSession(req: AppRequest, res: Response, userId: string) {
    // The new cookie replaces any session this browser already had, so end that one too
    // instead of leaving it signed in on the server with no browser holding it.
    if (req.sessionTokenHash) await this.sessions.revoke(req.sessionTokenHash);
    const token = await this.sessions.create(userId, { userAgent: req.get('user-agent'), ip: req.ip });
    res.cookie(this.config.session.cookieName, token, this.sessions.cookieOptions());
  }

  @Public()
  @Post('sign-in')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  async signIn(@Body() body: unknown, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    const input = parse(signInSchema, body);
    const [user] = await this.db.query<{ id: string; email: string; name: string; password_hash: string }>(
      'select id, email, name, password_hash from users where email = $1',
      [input.email],
    );
    // Same work whether or not the email exists, so timing doesn't reveal accounts.
    const ok = await verifyPassword(input.password, user?.password_hash ?? (await getDummyHash()));
    if (!user || !ok) throw new UnauthorizedException('That email and password do not match');
    await this.startSession(req, res, user.id);
    await this.activity.log(user, { category: 'sign_ins', action: 'signed in', detail: `from ${deviceName(req.get('user-agent'))}` });
    return { user: { id: user.id, email: user.email, name: user.name } };
  }

  @Public()
  @Post('sign-out')
  @HttpCode(204)
  async signOut(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    if (req.sessionTokenHash) await this.sessions.revoke(req.sessionTokenHash);
    res.clearCookie(this.config.session.cookieName, { path: '/' });
  }

  /** Who is signed in, and what the dashboard needs to know about this install. */
  @Public()
  @Get('me')
  me(@Req() req: AppRequest) {
    return {
      user: req.user ?? null,
      publicDashboard: this.config.publicDashboard,
      demoShopUrl: this.config.demoShop ? this.config.demoShopUrl : null,
      mail: this.mail.status(),
    };
  }

  /**
   * Always answers the same, so it can't be used to find out who has an account.
   * The link works once, for 30 minutes.
   */
  @Public()
  @Post('forgot')
  @HttpCode(202)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  async forgot(@Body() body: unknown) {
    const { email } = parse(z.object({ email: emailSchema }), body);
    const [user] = await this.db.query<{ id: string; name: string }>('select id, name from users where email = $1', [email]);
    if (user) {
      const token = randomToken();
      const now = this.clock.now();
      // A new link replaces any older one that wasn't used.
      await this.db.query('delete from password_resets where user_id = $1 and used_at is null', [user.id]);
      await this.db.query('insert into password_resets (user_id, token_hash, expires_at, created_at) values ($1, $2, $3, $4)', [
        user.id,
        sha256(token),
        new Date(now.getTime() + RESET_MINUTES * 60_000),
        now,
      ]);
      await this.mail.send({
        to: email,
        subject: 'Reset your Gleaner password',
        text: `Hi ${user.name},\n\nSomeone asked to reset the password for ${email}. If it was you, choose a new one here:\n\n${this.config.appUrl}/reset-password?token=${token}\n\nThe link works once, for ${RESET_MINUTES} minutes. If it wasn't you, ignore this email: your password stays the same.\n`,
      });
    }
    return { sent: true, mailConfigured: this.mail.configured };
  }

  /** Checks a reset link before showing the form, so a dead link says so straight away. */
  @Public()
  @Get('reset/:token')
  async resetInfo(@Param('token') token: string) {
    const row = await this.findReset(token);
    return { email: row.email };
  }

  @Public()
  @Post('reset')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  async reset(@Body() body: unknown, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    const input = parse(z.object({ token: tokenSchema, password: passwordSchema }), body);
    const row = await this.findReset(input.token);
    await this.db.query('update password_resets set used_at = $2 where id = $1', [row.reset_id, this.clock.now()]);
    await this.db.query('update users set password_hash = $2 where id = $1', [row.id, await hashPassword(input.password)]);
    // A new password signs out every old session, then this browser signs in.
    await this.sessions.revokeAll(row.id);
    await this.startSession(req, res, row.id);
    await this.activity.log(row, { category: 'settings', action: 'reset their password', detail: 'with an emailed link' });
    return { user: { id: row.id, email: row.email, name: row.name } };
  }

  private async findReset(token: string) {
    const parsed = tokenSchema.safeParse(token);
    if (!parsed.success) throw new NotFoundException('This reset link is not valid. Ask for a new one.');
    const [row] = await this.db.query<{ reset_id: string; id: string; email: string; name: string; expires_at: Date; used_at: Date | null }>(
      `select r.id as reset_id, r.expires_at, r.used_at, u.id, u.email, u.name
         from password_resets r join users u on u.id = r.user_id where r.token_hash = $1`,
      [sha256(parsed.data)],
    );
    if (!row || row.used_at) throw new NotFoundException('This reset link has already been used or is not valid. Ask for a new one.');
    if (new Date(row.expires_at) <= this.clock.now()) throw new NotFoundException('This reset link has expired. Ask for a new one.');
    return row;
  }

  /** What an invite is for, so the join page can say who invited you and as what. */
  @Public()
  @Get('invite/:token')
  async inviteInfo(@Param('token') token: string) {
    const invite = await this.findInvite(token);
    return { email: invite.email, role: invite.role, invitedBy: invite.invited_by_name };
  }

  @Public()
  @Post('invite/accept')
  @HttpCode(200)
  @Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } })
  async acceptInvite(@Body() body: unknown, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    const input = parse(z.object({ token: tokenSchema, name: nameSchema, password: passwordSchema }), body);
    const invite = await this.findInvite(input.token);
    const [taken] = await this.db.query('select 1 from users where email = $1', [invite.email]);
    if (taken) throw new BadRequestException({ message: 'This email already has an account. Sign in instead.', fields: {} });
    const now = this.clock.now();
    const [user] = await this.db.query<Parameters<typeof toSessionUser>[0]>(
      `insert into users (email, name, password_hash, role, created_at) values ($1, $2, $3, $4, $5)
       returning id, email, name, role, time_zone, currency, date_style, onboarding_hidden`,
      [invite.email, input.name, await hashPassword(input.password), invite.role, now],
    );
    await this.db.query('update invites set accepted_at = $2 where id = $1', [invite.id, now]);
    await this.startSession(req, res, user.id);
    await this.activity.log(user, { category: 'team', action: 'joined the team', targetType: null, targetId: null, targetName: null, detail: `as ${invite.role === 'admin' ? 'Admin' : 'Viewer'}` });
    return { user: toSessionUser(user) };
  }

  private async findInvite(token: string) {
    const parsed = tokenSchema.safeParse(token);
    if (!parsed.success) throw new NotFoundException('This invite link is not valid. Ask for a new one.');
    const [row] = await this.db.query<{ id: string; email: string; role: 'admin' | 'viewer'; expires_at: Date; accepted_at: Date | null; invited_by_name: string | null }>(
      `select i.id, i.email, i.role, i.expires_at, i.accepted_at, u.name as invited_by_name
         from invites i left join users u on u.id = i.invited_by where i.token_hash = $1`,
      [sha256(parsed.data)],
    );
    if (!row || row.accepted_at) throw new NotFoundException('This invite has already been used or was withdrawn. Ask for a new one.');
    if (new Date(row.expires_at) <= this.clock.now()) throw new NotFoundException('This invite has expired. Ask for a new one.');
    return row;
  }
}

