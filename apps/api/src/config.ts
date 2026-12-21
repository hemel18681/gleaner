import { z } from 'zod';

/**
 * Every setting comes from environment variables and is checked once at start-up,
 * so a typo fails loudly instead of half-working in production.
 */
const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => (v === undefined || v === '' ? undefined : v === 'true' || v === '1'));

const list = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    /** Public address of the dashboard (the web app). */
    APP_URL: z.string().url().default('http://localhost:3000'),
    /** Public address of this API. The demo shop is served from here. Defaults to http://localhost:PORT. */
    PUBLIC_API_URL: z.string().url().optional(),
    ALLOWED_ORIGINS: list,
    /** Postgres connection string. Leave empty to use PGlite (Postgres in WebAssembly). */
    DATABASE_URL: z.string().optional(),
    PGLITE_DIR: z.string().optional(),
    /** Bearer token for POST /api/jobs/run-due. Empty turns that endpoint off. */
    JOB_SECRET: z.string().optional().transform((v) => (v ? v : undefined)),
    /** Run due scrapers from inside the API every minute. On by default in development. */
    RUN_SCHEDULER: bool,
    /** Anyone can look at the dashboard without signing in (the public portfolio demo). Changes still need sign-in. */
    PUBLIC_DASHBOARD: bool,
    /** Serve the practice shop at /demo-shop. */
    DEMO_SHOP: bool,
    /** The name in the User-Agent and the token matched against robots.txt groups. */
    BOT_NAME: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{1,30}$/, 'letters, digits and dashes').default('Gleaner'),
    /** A page that says who runs the bot and how to ask it to stop. Shown in the User-Agent. */
    BOT_CONTACT_URL: z.string().url().optional(),
    /** Least time between two requests to one site, in milliseconds. Scrapers can ask for more, never less. */
    MIN_DELAY_MS: z.coerce.number().int().min(1000).max(60000).default(2000),
    MAX_PAGES_PER_RUN: z.coerce.number().int().min(1).max(200).default(50),
    /** Lets scrapers and webhooks reach localhost and private networks. Development only. */
    ALLOW_PRIVATE_TARGETS: bool,
    SESSION_COOKIE_NAME: z.string().default('gl_session'),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),
    COOKIE_SECURE: bool,
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(240),
    STRICT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
    /** smtp://user:pass@host:587 or smtps://… Without it, emails are written to the mail log instead of sent. */
    SMTP_URL: z.string().optional().transform((v) => (v ? v : undefined)),
    MAIL_FROM: z.string().default('Gleaner <alerts@gleaner.local>'),
  })
  .superRefine((env, ctx) => {
    const isProd = env.NODE_ENV === 'production';
    if (isProd && !env.DATABASE_URL) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['DATABASE_URL'], message: 'required when NODE_ENV=production (PGlite is for development and tests)' });
    }
    if (env.JOB_SECRET !== undefined && env.JOB_SECRET.length < 24) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['JOB_SECRET'], message: 'use at least 24 characters' });
    }
    if (env.SMTP_URL && !/^smtps?:\/\//.test(env.SMTP_URL)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['SMTP_URL'], message: 'use smtp://… or smtps://…' });
    }
    if (isProd && env.ALLOW_PRIVATE_TARGETS) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOW_PRIVATE_TARGETS'], message: 'not allowed in production' });
    }
  });

export type AppConfig = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const isProd = e.NODE_ENV === 'production';
  const appUrl = e.APP_URL.replace(/\/$/, '');
  const apiUrl = (e.PUBLIC_API_URL ?? `http://localhost:${e.PORT}`).replace(/\/$/, '');
  const contact = e.BOT_CONTACT_URL ?? `${appUrl}/bot`;
  return {
    env: e.NODE_ENV,
    isProd,
    port: e.PORT,
    appUrl,
    apiUrl,
    allowedOrigins: [new URL(appUrl).origin, ...e.ALLOWED_ORIGINS],
    databaseUrl: e.DATABASE_URL || undefined,
    pgliteDir: e.PGLITE_DIR || (e.NODE_ENV === 'development' ? './.data/pglite' : undefined),
    jobSecret: e.JOB_SECRET,
    runScheduler: e.RUN_SCHEDULER ?? e.NODE_ENV === 'development',
    publicDashboard: e.PUBLIC_DASHBOARD ?? false,
    demoShop: e.DEMO_SHOP ?? true,
    bot: {
      name: e.BOT_NAME,
      userAgent: `${e.BOT_NAME}/0.1 (+${contact})`,
      minDelayMs: e.MIN_DELAY_MS,
      maxPagesPerRun: e.MAX_PAGES_PER_RUN,
      allowPrivate: e.ALLOW_PRIVATE_TARGETS ?? e.NODE_ENV === 'development',
    },
    session: {
      cookieName: e.SESSION_COOKIE_NAME,
      ttlDays: e.SESSION_TTL_DAYS,
      secure: e.COOKIE_SECURE ?? isProd,
    },
    trustProxy: e.TRUST_PROXY ?? (isProd ? 1 : 0),
    mail: { smtpUrl: e.SMTP_URL, from: e.MAIL_FROM },
    demoShopUrl: `${apiUrl}/demo-shop`,
    rateLimit: { perMinute: e.RATE_LIMIT_PER_MINUTE, strictPerMinute: e.STRICT_RATE_LIMIT_PER_MINUTE },
  };
}

export const CONFIG = Symbol('CONFIG');
