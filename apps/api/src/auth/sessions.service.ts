import { Inject, Injectable } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config';
import { Clock, CLOCK } from '../common/clock';
import { randomToken, sha256 } from '../common/crypto';
import { deviceName, type SessionUser } from '../common/request';
import { DB, Db } from '../db/db';

const DAY = 24 * 60 * 60 * 1000;
const TOUCH_EVERY = 5 * 60 * 1000;

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: SessionUser['role'];
  time_zone: string;
  currency: string;
  date_style: SessionUser['dateStyle'];
  onboarding_hidden: boolean;
}

export const USER_COLUMNS = 'u.id, u.email, u.name, u.role, u.time_zone, u.currency, u.date_style, u.onboarding_hidden';

export function toSessionUser(row: UserRow): SessionUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    timeZone: row.time_zone,
    currency: row.currency,
    dateStyle: row.date_style,
    onboardingHidden: row.onboarding_hidden,
  };
}

/** Cookie sessions: a random token in an HTTP-only cookie, only its SHA-256 stored. */
@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(userId: string, meta: { userAgent?: string; ip?: string } = {}): Promise<string> {
    const token = randomToken();
    const now = this.clock.now();
    await this.db.query('insert into sessions (user_id, token_hash, expires_at, last_seen_at, created_at, user_agent, ip) values ($1, $2, $3, $4, $4, $5, $6)', [
      userId,
      sha256(token),
      this.expiry(),
      now,
      meta.userAgent?.slice(0, 300) ?? null,
      meta.ip?.slice(0, 64) ?? null,
    ]);
    await this.db.query('update users set last_active_at = $2 where id = $1', [userId, now]);
    return token;
  }

  /** Looks up a cookie token. Slides the expiry forward at most every few minutes to keep writes low. */
  async resolve(token: string): Promise<{ user: SessionUser; tokenHash: string; sessionId: string } | null> {
    const tokenHash = sha256(token);
    const [row] = await this.db.query<UserRow & { session_id: string; expires_at: Date; last_seen_at: Date }>(
      `select s.id as session_id, s.expires_at, s.last_seen_at, ${USER_COLUMNS}
         from sessions s join users u on u.id = s.user_id
        where s.token_hash = $1`,
      [tokenHash],
    );
    if (!row) return null;
    const now = this.clock.now();
    if (new Date(row.expires_at).getTime() <= now.getTime()) {
      await this.db.query('delete from sessions where id = $1', [row.session_id]);
      return null;
    }
    if (now.getTime() - new Date(row.last_seen_at).getTime() > TOUCH_EVERY) {
      await this.db.query('update sessions set last_seen_at = $2, expires_at = $3 where id = $1', [row.session_id, now, this.expiry()]);
      await this.db.query('update users set last_active_at = $2 where id = $1', [row.id, now]);
    }
    return { tokenHash, sessionId: row.session_id, user: toSessionUser(row) };
  }

  async revoke(tokenHash: string) {
    await this.db.query('delete from sessions where token_hash = $1', [tokenHash]);
  }

  /** Every place this person is signed in, the current one first. */
  async list(userId: string, currentId?: string) {
    const rows = await this.db.query<{ id: string; user_agent: string | null; ip: string | null; created_at: Date; last_seen_at: Date }>(
      'select id, user_agent, ip, created_at, last_seen_at from sessions where user_id = $1 and expires_at > $2 order by last_seen_at desc',
      [userId, this.clock.now()],
    );
    return rows
      .map((r) => ({ id: r.id, device: deviceName(r.user_agent), ip: r.ip, signedInAt: r.created_at, lastActiveAt: r.last_seen_at, current: r.id === currentId }))
      .sort((a, b) => Number(b.current) - Number(a.current));
  }

  async revokeById(userId: string, sessionId: string) {
    const rows = await this.db.query('delete from sessions where id = $1 and user_id = $2 returning id', [sessionId, userId]);
    return rows.length > 0;
  }

  /** Signs a person out everywhere except, optionally, the session they are using. */
  async revokeAll(userId: string, exceptId?: string) {
    const rows = await this.db.query('delete from sessions where user_id = $1 and ($2::uuid is null or id <> $2::uuid) returning id', [userId, exceptId ?? null]);
    return rows.length;
  }

  cookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.config.session.secure,
      path: '/',
      maxAge: this.config.session.ttlDays * DAY,
    };
  }

  private expiry() {
    return new Date(this.clock.now().getTime() + this.config.session.ttlDays * DAY);
  }
}
