import { Inject, Injectable, Logger } from "@nestjs/common";
import { Clock, CLOCK } from "../common/clock";
import type { SessionUser } from "../common/request";
import { DB, Db } from "../db/db";
import { toCsv } from "../data/export";

export type ActivityCategory =
  | "scrapers"
  | "alerts"
  | "team"
  | "sign_ins"
  | "exports"
  | "settings";

export interface ActivityEntry {
  category: ActivityCategory;
  /** A past-tense verb phrase: "changed the recipe of", "paused the alert". */
  action: string;
  targetType?: "scraper" | "alert" | "user" | "invite" | "run" | "item" | null;
  targetId?: string | null;
  targetName?: string | null;
  detail?: string | null;
}

const KEEP_DAYS = 90;
const DAY = 86_400_000;

/** Who changed what, and when. Writing an entry never fails the change it records. */
@Injectable()
export class ActivityService {
  private readonly logger = new Logger("Activity");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async log(
    user: Pick<SessionUser, "id" | "name"> | null | undefined,
    entry: ActivityEntry,
  ) {
    try {
      await this.db.query(
        `insert into activity (at, user_id, user_name, category, action, target_type, target_id, target_name, detail)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          this.clock.now(),
          user?.id ?? null,
          user?.name ?? "Gleaner",
          entry.category,
          entry.action,
          entry.targetType ?? null,
          entry.targetId ?? null,
          entry.targetName?.slice(0, 200) ?? null,
          entry.detail?.slice(0, 500) ?? null,
        ],
      );
    } catch (err) {
      this.logger.error(
        `Could not record activity: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  async list(filter: {
    userId?: string;
    category?: ActivityCategory;
    days: number;
    before?: number;
    limit: number;
  }) {
    const where = ["a.at > $1"];
    const params: unknown[] = [
      new Date(this.clock.now().getTime() - filter.days * DAY),
    ];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replace("?", `$${params.length}`));
    };
    if (filter.userId) add("a.user_id = ?", filter.userId);
    if (filter.category) add("a.category = ?", filter.category);
    if (filter.before) add("a.id < ?", filter.before);
    params.push(filter.limit + 1);
    const rows = await this.db.query<{ id: number }>(
      `select a.id, a.at, a.user_id as "userId", a.user_name as "userName", a.category, a.action, a.target_type as "targetType",
              a.target_id as "targetId", a.target_name as "targetName", a.detail,
              case a.target_type
                when 'scraper' then exists (select 1 from scrapers s where s.id::text = a.target_id)
                when 'alert' then exists (select 1 from alert_rules r where r.id::text = a.target_id)
                when 'run' then exists (select 1 from runs r where r.id::text = a.target_id)
                else false
              end as "targetExists"
         from activity a where ${where.join(" and ")} order by a.id desc limit $${params.length}`,
      params,
    );
    const more = rows.length > filter.limit;
    const page = rows.slice(0, filter.limit);
    const people = await this.db.query<{ id: string; name: string }>(
      `select distinct u.id, u.name from activity a join users u on u.id = a.user_id where a.at > $1 order by u.name`,
      [params[0]],
    );
    return {
      entries: page,
      nextBefore: more ? page[page.length - 1].id : null,
      people,
    };
  }

  async csv(filter: {
    userId?: string;
    category?: ActivityCategory;
    days: number;
  }) {
    const { entries } = await this.list({ ...filter, limit: 5000 });
    const rows = (entries as unknown as Record<string, unknown>[]).map((e) => [
      e.at instanceof Date ? e.at.toISOString() : e.at,
      e.userName,
      e.category,
      e.action,
      e.targetName,
      e.detail,
    ]);
    return toCsv(["at", "who", "category", "action", "target", "detail"], rows);
  }

  /** Drops entries older than 90 days. Called by the scheduler once a day. */
  async prune() {
    await this.db.query("delete from activity where at < $1", [
      new Date(this.clock.now().getTime() - KEEP_DAYS * DAY),
    ]);
  }
}
