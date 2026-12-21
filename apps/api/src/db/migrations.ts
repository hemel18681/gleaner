/**
 * Numbered, forward-only migrations. Add a new entry to change the schema;
 * never edit one that has shipped. Kept in TypeScript so the build copies them.
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: '001_init',
    sql: `
      create table users (
        id uuid primary key default gen_random_uuid(),
        email text not null unique,
        name text not null,
        password_hash text not null,
        created_at timestamptz not null default now()
      );

      create table sessions (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references users(id) on delete cascade,
        token_hash text not null unique,
        expires_at timestamptz not null,
        last_seen_at timestamptz not null default now(),
        created_at timestamptz not null default now()
      );

      -- One row per site recipe. locked_until is the lease a runner holds while it runs,
      -- so two runners (the API timer and GitHub Actions) never run one scraper at once.
      create table scrapers (
        id uuid primary key default gen_random_uuid(),
        name text not null,
        description text,
        recipe jsonb not null,
        interval_minutes int not null default 360 check (interval_minutes between 15 and 10080),
        min_delay_ms int not null default 2000 check (min_delay_ms between 1000 and 60000),
        max_pages int not null default 10 check (max_pages between 1 and 200),
        enabled boolean not null default true,
        next_run_at timestamptz,
        locked_until timestamptz,
        last_run_at timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index scrapers_due on scrapers (next_run_at) where enabled;

      create table runs (
        id uuid primary key default gen_random_uuid(),
        scraper_id uuid not null references scrapers(id) on delete cascade,
        trigger text not null check (trigger in ('schedule', 'manual', 'seed')),
        runner text not null default 'api',
        status text not null check (status in ('running', 'succeeded', 'partial', 'failed', 'suspicious')),
        started_at timestamptz not null,
        finished_at timestamptz,
        pages_fetched int not null default 0,
        pages_failed int not null default 0,
        pages_blocked int not null default 0,
        items_found int not null default 0,
        items_new int not null default 0,
        items_changed int not null default 0,
        items_removed int not null default 0,
        bytes bigint not null default 0,
        note text,
        error text
      );
      create index runs_by_scraper on runs (scraper_id, started_at desc);
      create index runs_by_time on runs (started_at desc);

      create table run_logs (
        id bigserial primary key,
        run_id uuid not null references runs(id) on delete cascade,
        at timestamptz not null,
        level text not null check (level in ('info', 'warn', 'error')),
        message text not null
      );
      create index run_logs_by_run on run_logs (run_id, id);

      -- The latest known state of each thing a scraper tracks.
      create table items (
        id uuid primary key default gen_random_uuid(),
        scraper_id uuid not null references scrapers(id) on delete cascade,
        key text not null,
        url text,
        title text,
        image_url text,
        data jsonb not null,
        hash text not null,
        price numeric(14, 2),
        currency text,
        in_stock boolean,
        first_seen_at timestamptz not null,
        last_seen_at timestamptz not null,
        last_changed_at timestamptz not null,
        removed_at timestamptz,
        unique (scraper_id, key)
      );

      -- A snapshot is written only when tracked values change, so history stays small.
      create table item_snapshots (
        id bigserial primary key,
        item_id uuid not null references items(id) on delete cascade,
        run_id uuid references runs(id) on delete set null,
        at timestamptz not null,
        data jsonb not null,
        price numeric(14, 2),
        in_stock boolean
      );
      create index item_snapshots_by_item on item_snapshots (item_id, at);

      create table changes (
        id bigserial primary key,
        scraper_id uuid not null references scrapers(id) on delete cascade,
        item_id uuid not null references items(id) on delete cascade,
        run_id uuid references runs(id) on delete set null,
        at timestamptz not null,
        kind text not null check (kind in ('new', 'removed', 'returned', 'price_down', 'price_up', 'out_of_stock', 'back_in_stock', 'changed')),
        field text,
        old_value jsonb,
        new_value jsonb,
        pct numeric(8, 1)
      );
      create index changes_by_time on changes (at desc, id desc);
      create index changes_by_scraper on changes (scraper_id, at desc);
      create index changes_by_run on changes (run_id);

      create table alert_rules (
        id uuid primary key default gen_random_uuid(),
        name text not null,
        scraper_id uuid references scrapers(id) on delete cascade,
        kind text not null check (kind in ('price_below', 'price_drop', 'new_item', 'back_in_stock', 'removed', 'run_problem')),
        threshold numeric(14, 2),
        channel text not null check (channel in ('webhook', 'log')),
        webhook_url text,
        enabled boolean not null default true,
        created_at timestamptz not null default now(),
        check (channel <> 'webhook' or webhook_url is not null)
      );

      create table alert_deliveries (
        id bigserial primary key,
        rule_id uuid not null references alert_rules(id) on delete cascade,
        run_id uuid references runs(id) on delete set null,
        at timestamptz not null,
        status text not null check (status in ('sent', 'failed', 'logged')),
        matches int not null,
        message text not null,
        response_status int,
        error text
      );
      create index alert_deliveries_by_time on alert_deliveries (at desc);
    `,
  },
  {
    id: '002_v2',
    sql: `
      -- Roles: admins change things, viewers look and export.
      alter table users add column role text not null default 'admin' check (role in ('admin', 'viewer'));
      alter table users add column time_zone text not null default 'UTC';
      alter table users add column currency text not null default 'USD';
      alter table users add column date_style text not null default 'day' check (date_style in ('day', 'month'));
      alter table users add column onboarding_hidden boolean not null default false;
      alter table users add column last_active_at timestamptz;

      alter table sessions add column user_agent text;
      alter table sessions add column ip text;

      -- One-use links. Only the hash of each token is stored.
      create table password_resets (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references users(id) on delete cascade,
        token_hash text not null unique,
        expires_at timestamptz not null,
        used_at timestamptz,
        created_at timestamptz not null default now()
      );
      create table invites (
        id uuid primary key default gen_random_uuid(),
        email text not null,
        role text not null check (role in ('admin', 'viewer')),
        token_hash text not null unique,
        invited_by uuid references users(id) on delete set null,
        expires_at timestamptz not null,
        accepted_at timestamptz,
        created_at timestamptz not null default now()
      );

      -- Who changed what. Kept for 90 days.
      create table activity (
        id bigserial primary key,
        at timestamptz not null,
        user_id uuid references users(id) on delete set null,
        user_name text,
        category text not null check (category in ('scrapers', 'alerts', 'team', 'sign_ins', 'exports', 'settings')),
        action text not null,
        target_type text,
        target_id text,
        target_name text,
        detail text
      );
      create index activity_by_time on activity (at desc, id desc);

      -- Email alerts, and alerts for one item or for names that contain a word.
      alter table alert_rules add column email text;
      alter table alert_rules drop constraint if exists alert_rules_channel_check;
      alter table alert_rules drop constraint if exists alert_rules_check;
      alter table alert_rules add constraint alert_rules_channel_check check (channel in ('webhook', 'email', 'log'));
      alter table alert_rules add constraint alert_rules_target_check check ((channel <> 'webhook' or webhook_url is not null) and (channel <> 'email' or email is not null));
      alter table alert_rules add column item_id uuid references items(id) on delete cascade;
      alter table alert_rules add column keyword text;
      alter table alert_rules add column updated_at timestamptz not null default now();
      alter table alert_deliveries drop constraint if exists alert_deliveries_status_check;
      alter table alert_deliveries add constraint alert_deliveries_status_check check (status in ('sent', 'failed', 'logged', 'emailed'));
      alter table alert_deliveries add column test boolean not null default false;

      -- Stopping a run: the runner checks this flag before each page.
      alter table runs drop constraint if exists runs_status_check;
      alter table runs add constraint runs_status_check check (status in ('running', 'succeeded', 'partial', 'failed', 'suspicious', 'stopped'));
      alter table runs add column stop_requested boolean not null default false;
      alter table runs add column started_by uuid references users(id) on delete set null;
      -- Set after the key field changes: the next run re-matches items, so it sends no alerts.
      alter table scrapers add column quiet_next_run boolean not null default false;

      -- Emails Gleaner sent or would have sent. Without an SMTP server, this is where they go.
      create table mail_log (
        id bigserial primary key,
        at timestamptz not null,
        to_address text not null,
        subject text not null,
        status text not null check (status in ('sent', 'failed', 'not_configured')),
        error text
      );
    `,
  },
];
