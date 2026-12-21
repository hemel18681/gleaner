"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AccountTabs, Strength } from "@/components/account-tabs";
import { useConfirm, useToast } from "@/components/feedback";
import { useSession } from "@/components/session";
import { Empty, ErrorNotice, Field, Loading, Spinner } from "@/components/ui";
import { useData } from "@/components/use-data";
import { useTitle } from "@/components/use-title";
import { ApiError, api } from "@/lib/api";
import {
  dateTime,
  initials,
  relative,
  shortDate,
  zoneGroups,
  zoneLabel,
  zoneOffset,
} from "@/lib/format";
import type { SessionRow, User } from "@/lib/types";

const CURRENCIES = [
  ["USD", "US dollar"],
  ["EUR", "Euro"],
  ["GBP", "British pound"],
  ["BDT", "Bangladeshi taka"],
  ["INR", "Indian rupee"],
  ["JPY", "Japanese yen"],
  ["CAD", "Canadian dollar"],
  ["AUD", "Australian dollar"],
] as const;

function zones(): string[] {
  try {
    return (
      Intl as unknown as { supportedValuesOf(k: string): string[] }
    ).supportedValuesOf("timeZone");
  } catch {
    return ["UTC", "Asia/Dhaka", "Europe/London", "America/New_York"];
  }
}

function Profile({ user, since }: { user: User; since: string | null }) {
  const { setUser } = useSession();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const emailChanged = email.trim().toLowerCase() !== user.email;

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const r = await api<{ user: User }>("/account/profile", {
        method: "PUT",
        body: { name, email, password: emailChanged ? password : undefined },
      });
      setUser(r.user);
      setPassword("");
      toast(
        emailChanged
          ? `Saved. Sign in with ${r.user.email} from now on.`
          : "Profile saved.",
      );
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      toast((err as Error).message, { tone: "bad" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" aria-labelledby="s-profile">
      <div className="card-head">
        <h2 id="s-profile">Profile</h2>
      </div>
      <div
        style={{
          display: "flex",
          gap: 14,
          alignItems: "center",
          marginBottom: 14,
        }}
      >
        <span className="avatar lg" aria-hidden="true">
          {initials(user.name)}
        </span>
        <div>
          <strong>{user.name}</strong>
          <div className="muted small">
            {user.role === "admin" ? "Admin" : "Viewer"}
            {since &&
              ` · since ${shortDate(since, user.timeZone, user.dateStyle)} ${new Date(since).getFullYear()}`}
          </div>
        </div>
      </div>
      <form onSubmit={save} noValidate>
        <Field label="Name" htmlFor="s-n" error={errors.name}>
          <input
            id="s-n"
            value={name}
            maxLength={80}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name}
          />
        </Field>
        <Field
          label="Email"
          htmlFor="s-e"
          error={errors.email}
          hint="You sign in with this. Changing it asks for your password."
        >
          <input
            id="s-e"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!errors.email}
          />
        </Field>
        {emailChanged && (
          <Field label="Your password" htmlFor="s-pw" error={errors.password}>
            <input
              id="s-pw"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!errors.password}
            />
          </Field>
        )}
        <div className="form-actions">
          <button
            className="btn btn-primary"
            disabled={saving || (name === user.name && !emailChanged)}
          >
            {saving ? <Spinner size={14} /> : null}
            Save profile
          </button>
        </div>
      </form>
    </section>
  );
}

function Password({ onChanged }: { onChanged: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!current) local.current = "Enter your current password";
    if (next.length < 10) local.next = "Use at least 10 characters";
    if (repeat !== next) local.repeat = "This doesn't match the new password";
    setErrors(local);
    if (Object.keys(local).length) return;
    setSaving(true);
    try {
      const r = await api<{ signedOut: number }>("/account/password", {
        body: { current, next },
      });
      setCurrent("");
      setNext("");
      setRepeat("");
      toast(
        r.signedOut
          ? `Password changed. Signed out of ${r.signedOut} other ${r.signedOut === 1 ? "session" : "sessions"}.`
          : "Password changed.",
      );
      onChanged();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      toast((err as Error).message, { tone: "bad" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" aria-labelledby="s-password">
      <div className="card-head">
        <h2 id="s-password">Password</h2>
      </div>
      <form onSubmit={save} noValidate>
        <input
          type="text"
          name="username"
          autoComplete="username"
          hidden
          readOnly
        />
        <Field label="Current password" htmlFor="s-c" error={errors.current}>
          <input
            id="s-c"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            aria-invalid={!!errors.current}
          />
        </Field>
        <Field label="New password" htmlFor="s-p" error={errors.next}>
          <input
            id="s-p"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={!!errors.next}
          />
          {!errors.next && <Strength value={next} />}
        </Field>
        <Field label="Repeat new password" htmlFor="s-r" error={errors.repeat}>
          <input
            id="s-r"
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            aria-invalid={!!errors.repeat}
          />
        </Field>
        <div className="form-actions">
          <button className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={14} /> : null}
            Change password
          </button>
          <span className="muted small">Signs you out everywhere else</span>
        </div>
      </form>
    </section>
  );
}

function Sessions({ tick }: { tick: number }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { prefs } = useSession();
  const { data, error, reload } = useData<SessionRow[]>(
    `/account/sessions?t=${tick}`,
  );
  const others = data?.filter((s) => !s.current).length ?? 0;

  async function signOut(s: SessionRow) {
    await api(`/account/sessions/${s.id}`, { method: "DELETE" }).catch(
      (e: Error) => toast(e.message, { tone: "bad" }),
    );
    toast(`Signed out ${s.device}.`);
    reload();
  }
  async function signOutOthers() {
    const ok = await confirm({
      title: "Sign out everywhere else?",
      body: `This ends ${others} other ${others === 1 ? "session" : "sessions"}. You stay signed in here.`,
      confirm: "Sign out the others",
    });
    if (!ok) return;
    const r = await api<{ signedOut: number }>(
      "/account/sessions/sign-out-others",
      { method: "POST" },
    );
    toast(
      `Signed out of ${r.signedOut} other ${r.signedOut === 1 ? "session" : "sessions"}.`,
    );
    reload();
  }

  return (
    <section className="card wide-card" aria-labelledby="s-sessions">
      <div className="card-head">
        <h2 id="s-sessions">Where you&apos;re signed in</h2>
        <button className="btn" onClick={signOutOthers} disabled={!others}>
          Sign out everywhere else
        </button>
      </div>
      {error && <ErrorNotice error={error} retry={reload} />}
      {!data && !error && <Loading what="sessions" />}
      {data && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Device</th>
                <th>Signed in</th>
                <th>Last active</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id}>
                  <td className="primary">
                    {s.device}
                    <span className="cell-sub">
                      {s.current ? "This device" : "Another device"}
                      {s.ip ? ` · ${s.ip}` : ""}
                    </span>
                  </td>
                  <td data-label="Signed in" className="muted">
                    {dateTime(s.signedInAt, prefs.timeZone, prefs.dateStyle)}
                  </td>
                  <td data-label="Last active" className="muted">
                    {s.current ? "Now" : relative(s.lastActiveAt)}
                  </td>
                  <td data-label="" className="right">
                    {!s.current && (
                      <button className="btn" onClick={() => signOut(s)}>
                        Sign out
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Preferences({ user }: { user: User }) {
  const { setUser } = useSession();
  const toast = useToast();
  const [timeZone, setTimeZone] = useState(user.timeZone);
  const [currency, setCurrency] = useState(user.currency);
  const [dateStyle, setDateStyle] = useState(user.dateStyle);
  const [saving, setSaving] = useState(false);
  const list = useMemo(() => {
    const all = zones();
    return all.includes(timeZone) ? all : [timeZone, ...all];
  }, [timeZone]);
  const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sample = "2026-12-21T09:00:00Z";

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api<{ user: User }>("/account/preferences", {
        method: "PUT",
        body: { timeZone, currency, dateStyle },
      });
      setUser(r.user);
      toast("Preferences saved. Times and charts follow them now.");
    } catch (err) {
      toast((err as Error).message, { tone: "bad" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" id="preferences" aria-labelledby="s-prefs">
      <div className="card-head">
        <h2 id="s-prefs">Preferences</h2>
      </div>
      <form onSubmit={save}>
        <Field
          label="Time zone"
          htmlFor="s-t"
          hint={
            timeZone !== browser
              ? `Times and the days in charts follow this. This browser is on ${zoneLabel(browser)} time.`
              : "Times and the days in charts follow this."
          }
        >
          <select
            id="s-t"
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
          >
            {zoneGroups(list).map((g) => (
              <optgroup key={g.region} label={g.region}>
                {g.zones.map((z) => (
                  <option key={z} value={z}>
                    {zoneLabel(z)} ({zoneOffset(z)})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
        {timeZone !== browser && (
          <button
            type="button"
            className="link-btn small"
            style={{ marginTop: -6, marginBottom: 12 }}
            onClick={() => setTimeZone(browser)}
          >
            Use this browser&apos;s time zone
          </button>
        )}
        <Field
          label="Currency when a site shows none"
          htmlFor="s-cu"
          hint="Used when you pick a currency for new scrapers and alerts."
        >
          <select
            id="s-cu"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {CURRENCIES.map(([code, name]) => (
              <option key={code} value={code}>
                {name} ({code})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date style" htmlFor="s-d">
          <select
            id="s-d"
            value={dateStyle}
            onChange={(e) => setDateStyle(e.target.value as User["dateStyle"])}
          >
            <option value="day">{dateTime(sample, "UTC", "day")}</option>
            <option value="month">{dateTime(sample, "UTC", "month")}</option>
          </select>
        </Field>
        <div className="form-actions">
          <button className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={14} /> : null}
            Save preferences
          </button>
        </div>
      </form>
    </section>
  );
}

function MailCard() {
  const { mail } = useSession();
  return (
    <section className="card" aria-labelledby="s-mail">
      <div className="card-head">
        <h2 id="s-mail">Email for alerts</h2>
        <span className={`pill ${mail.configured ? "good" : ""}`}>
          {mail.configured ? "Working" : "Not set up"}
        </span>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        {mail.configured
          ? "Alert emails, password resets and invites are sent through this server."
          : "Set SMTP_URL on the server to send emails. Until then, email alerts are written to the alert log, and invite links are shown for you to send yourself."}
      </p>
      <dl className="kv">
        <dt>From</dt>
        <dd className="mono small">{mail.from}</dd>
        <dt>Server</dt>
        <dd className={mail.server ? "mono small" : "muted"}>
          {mail.server ?? "none"}
        </dd>
      </dl>
    </section>
  );
}

export default function SettingsPage() {
  useTitle("Settings");
  const router = useRouter();
  const { user } = useSession();
  const account = useData<{ memberSince: string | null }>(
    user ? "/account" : null,
  );
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (window.location.hash === "#preferences")
      document.getElementById("preferences")?.scrollIntoView();
  }, []);

  if (!user)
    return (
      <div className="card">
        <Empty title="Sign in to see your settings">
          <button
            className="btn btn-primary"
            onClick={() => router.push("/sign-in?next=/settings")}
          >
            Sign in
          </button>
        </Empty>
      </div>
    );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>
            Your profile, password, where you&apos;re signed in, and how times
            and prices are shown.
          </p>
        </div>
      </div>
      <AccountTabs />
      <div className="settings-grid">
        <Profile user={user} since={account.data?.memberSince ?? null} />
        <Password onChanged={() => setTick((t) => t + 1)} />
        <Sessions tick={tick} />
        <Preferences user={user} />
        <MailCard />
      </div>
    </>
  );
}
