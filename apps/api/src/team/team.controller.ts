import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, Post, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service';
import { Clock, CLOCK } from '../common/clock';
import { randomToken, sha256 } from '../common/crypto';
import { AnyRole } from '../common/decorators';
import type { AppRequest } from '../common/request';
import { emailSchema, idParam, parse } from '../common/validation';
import { AppConfig, CONFIG } from '../config';
import { DB, Db } from '../db/db';
import { MailService } from '../mail/mail.service';

const roleSchema = z.enum(['admin', 'viewer']);
const INVITE_DAYS = 7;
const roleName = (r: string) => (r === 'admin' ? 'Admin' : 'Viewer');

/** Members, their roles and invites. Anyone signed in can see the team; only admins change it. */
@Controller('team')
export class TeamController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly mail: MailService,
    private readonly activity: ActivityService,
  ) {}

  /** Signed-in people only, viewers included. Never shown in the public demo: it lists emails. */
  @AnyRole()
  @Get()
  async list() {
    const members = await this.db.query(
      `select id, name, email, role, created_at as "createdAt", last_active_at as "lastActiveAt" from users order by role, name`,
    );
    const invites = await this.db.query(
      `select i.id, i.email, i.role, i.created_at as "createdAt", i.expires_at as "expiresAt", u.name as "invitedBy"
         from invites i left join users u on u.id = i.invited_by
        where i.accepted_at is null and i.expires_at > $1 order by i.created_at desc`,
      [this.clock.now()],
    );
    return { members, invites, mailConfigured: this.mail.configured };
  }

  /** Makes a one-use link. It is emailed when SMTP is set up and always returned, so an admin can send it themselves. */
  @Post('invites')
  async invite(@Req() req: AppRequest, @Body() body: unknown) {
    const input = parse(z.object({ email: emailSchema, role: roleSchema.default('viewer') }), body);
    const [member] = await this.db.query('select 1 from users where email = $1', [input.email]);
    if (member) throw new BadRequestException({ message: 'Some fields need attention', fields: { email: 'This person is already on the team' } });
    const token = randomToken();
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000);
    // A second invite to the same address replaces the first.
    await this.db.query('delete from invites where email = $1 and accepted_at is null', [input.email]);
    const [row] = await this.db.query<{ id: string }>(
      'insert into invites (email, role, token_hash, invited_by, expires_at, created_at) values ($1, $2, $3, $4, $5, $6) returning id',
      [input.email, input.role, sha256(token), req.user!.id, expiresAt, now],
    );
    const link = `${this.config.appUrl}/invite/${token}`;
    const sent = await this.mail.send({
      to: input.email,
      subject: `${req.user!.name} invited you to Gleaner`,
      text: `${req.user!.name} invited you to their Gleaner as ${roleName(input.role)}.\n\nJoin here:\n\n${link}\n\nThe link works once and expires in ${INVITE_DAYS} days.\n`,
    });
    await this.activity.log(req.user, { category: 'team', action: 'invited', targetType: 'invite', targetId: row.id, targetName: input.email, detail: `as ${roleName(input.role)}` });
    return { id: row.id, email: input.email, role: input.role, expiresAt, link, emailed: sent.status === 'sent' };
  }

  @Delete('invites/:id')
  @HttpCode(204)
  async withdraw(@Req() req: AppRequest, @Param('id') id: string) {
    const rows = await this.db.query<{ email: string }>('delete from invites where id = $1 and accepted_at is null returning email', [idParam(id, 'invite')]);
    if (!rows.length) throw new NotFoundException('No such invite');
    await this.activity.log(req.user, { category: 'team', action: 'withdrew the invite for', targetType: 'invite', targetName: rows[0].email });
  }

  @Put(':id/role')
  async setRole(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    const userId = idParam(id, 'person');
    const { role } = parse(z.object({ role: roleSchema }), body);
    if (userId === req.user!.id) throw new ForbiddenException('You cannot change your own role. Ask another admin.');
    const [row] = await this.db.query<{ name: string; role: string }>('select name, role from users where id = $1', [userId]);
    if (!row) throw new NotFoundException('No such person');
    if (row.role === role) return { id: userId, role };
    await this.db.query('update users set role = $2 where id = $1', [userId, role]);
    await this.activity.log(req.user, { category: 'team', action: 'changed the role of', targetType: 'user', targetId: userId, targetName: row.name, detail: `${roleName(row.role)} → ${roleName(role)}` });
    return { id: userId, role };
  }

  /** Removes someone and signs them out. You can't remove yourself, so there is always an admin. */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: AppRequest, @Param('id') id: string) {
    const userId = idParam(id, 'person');
    if (userId === req.user!.id) throw new ForbiddenException('You cannot remove yourself. Ask another admin.');
    const rows = await this.db.query<{ name: string }>('delete from users where id = $1 returning name', [userId]);
    if (!rows.length) throw new NotFoundException('No such person');
    await this.activity.log(req.user, { category: 'team', action: 'removed', targetType: 'user', targetName: rows[0].name });
  }
}
