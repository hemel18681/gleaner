"use client";

import { useState, type FormEvent } from "react";
import { AccountTabs } from "@/components/account-tabs";
import { useConfirm, useToast } from "@/components/feedback";
import { useGuard } from "@/components/guard";
import { useSession } from "@/components/session";
import { Empty, ErrorNotice, Field, Loading, Spinner } from "@/components/ui";
import { useData } from "@/components/use-data";
import { useTitle } from "@/components/use-title";
import { ApiError, api } from "@/lib/api";
import { initials, relative, shortDate } from "@/lib/format";
import type { Invite, Member, Role } from "@/lib/types";

const ROLE: Record<Role, string> = { admin: "Admin", viewer: "Viewer" };

export default function TeamPage() {
  useTitle("Team");
  const { user, canEdit, prefs, mail } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const guard = useGuard();
  const { data, error, reload } = useData<{
    members: Member[];
    invites: Invite[];
  }>(user ? "/team" : null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [made, setMade] = useState<Invite | null>(null);
  const admins = (data?.members ?? [])
    .filter((m) => m.role === "admin")
    .map((m) => m.name)
    .join(" or ");

  const invite = guard(async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setErrors({});
    setMade(null);
    try {
      const inv = await api<Invite>("/team/invites", { body: { email, role } });
      setMade(inv);
      setEmail("");
      toast(
        inv.emailed
          ? `Invite emailed to ${inv.email}.`
          : `Invite ready for ${inv.email}. Copy the link below.`,
      );
      reload();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      toast((err as Error).message, { tone: "bad" });
    } finally {
      setSending(false);
    }
  });

  const changeRole = guard(async (m: Member, next: Role) => {
    try {
      await api(`/team/${m.id}/role`, { method: "PUT", body: { role: next } });
      toast(
        `${m.name} is now ${ROLE[next] === "Admin" ? "an admin" : "a viewer"}.`,
      );
      reload();
    } catch (err) {
      toast((err as Error).message, { tone: "bad" });
    }
  });

  const remove = guard(async (m: Member) => {
    const ok = await confirm({
      title: `Remove ${m.name}?`,
      body: `${m.name} is signed out at once and can't sign in again unless you invite ${m.email} again.`,
      confirm: "Remove",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/team/${m.id}`, { method: "DELETE" });
      toast(`${m.name} removed.`);
      reload();
    } catch (err) {
      toast((err as Error).message, { tone: "bad" });
    }
  });

  const withdraw = guard(async (i: Invite) => {
    await api(`/team/invites/${i.id}`, { method: "DELETE" }).catch(
      (err: Error) => toast(err.message, { tone: "bad" }),
    );
    toast(`Invite for ${i.email} withdrawn. The link no longer works.`);
    if (made?.id === i.id) setMade(null);
    reload();
  });

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Invite link copied.");
    } catch {
      toast("Select the link and copy it yourself.", { tone: "bad" });
    }
  }

  if (!user)
    return (
      <div className="card">
        <Empty title="Sign in to see the team">
          <p style={{ margin: 0 }}>
            The team list shows people&apos;s emails, so it isn&apos;t part of
            the public demo.
          </p>
        </Empty>
      </div>
    );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Team</h1>
          <p>
            Admins can change scrapers, alerts and the team. Viewers can look
            around and export.
          </p>
        </div>
      </div>
      <AccountTabs />
      {error && <ErrorNotice error={error} retry={reload} />}
      {!data && !error && <Loading what="the team" />}
      {data && (
        <>
          <div className="grid-2">
            <section className="card" aria-labelledby="t-members">
              <div className="card-head">
                <h2 id="t-members">Members</h2>
                <span className="muted small num">{data.members.length}</span>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th>Role</th>
                      <th>Last active</th>
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.members.map((m) => (
                      <tr key={m.id}>
                        <td className="primary">
                          <span
                            style={{
                              display: "flex",
                              gap: 10,
                              alignItems: "center",
                            }}
                          >
                            <span className="avatar" aria-hidden="true">
                              {initials(m.name)}
                            </span>
                            <span style={{ minWidth: 0 }}>
                              {m.name}
                              <span className="cell-sub">{m.email}</span>
                            </span>
                          </span>
                        </td>
                        <td data-label="Role">
                          <span
                            className={`role ${m.role === "admin" ? "admin" : ""}`}
                          >
                            {ROLE[m.role]}
                          </span>
                        </td>
                        <td data-label="Last active" className="muted">
                          {m.id === user.id
                            ? "Now"
                            : m.lastActiveAt
                              ? relative(m.lastActiveAt)
                              : "Not yet"}
                        </td>
                        <td data-label="" className="right">
                          {m.id === user.id ? (
                            <span className="muted small">You</span>
                          ) : canEdit ? (
                            <div
                              className="actions"
                              style={{
                                justifyContent: "flex-end",
                                flexWrap: "nowrap",
                              }}
                            >
                              <select
                                aria-label={`Role for ${m.name}`}
                                value={m.role}
                                onChange={(e) =>
                                  changeRole(m, e.target.value as Role)
                                }
                                style={{ width: "auto", minWidth: 120 }}
                              >
                                <option value="viewer">Viewer</option>
                                <option value="admin">Admin</option>
                              </select>
                              <button
                                className="btn btn-ghost btn-danger"
                                onClick={() => remove(m)}
                              >
                                Remove
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="card" aria-labelledby="t-invite">
              <div className="card-head">
                <h2 id="t-invite">Invite someone</h2>
              </div>
              {!canEdit ? (
                <p className="muted">
                  Only admins can invite people. Ask {admins || "an admin"} if
                  someone else needs access.
                </p>
              ) : (
                <form
                  onSubmit={(e) => (e.preventDefault(), invite(e))}
                  noValidate
                >
                  <Field label="Email" htmlFor="t-e" error={errors.email}>
                    <input
                      id="t-e"
                      type="email"
                      inputMode="email"
                      placeholder="name@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={!!errors.email}
                    />
                  </Field>
                  <Field
                    label="Role"
                    htmlFor="t-r"
                    hint={
                      role === "admin"
                        ? "Can change scrapers, alerts and the team."
                        : "Can look around and export, but not change anything."
                    }
                  >
                    <select
                      id="t-r"
                      value={role}
                      onChange={(e) => setRole(e.target.value as Role)}
                    >
                      <option value="viewer">Viewer</option>
                      <option value="admin">Admin</option>
                    </select>
                  </Field>
                  <button className="btn btn-primary" disabled={sending}>
                    {sending ? <Spinner size={14} /> : null}
                    {mail.configured ? "Send invite" : "Make invite link"}
                  </button>
                </form>
              )}
              {made && (
                <>
                  <div
                    className="notice notice-good"
                    style={{ margin: "14px 0 8px" }}
                  >
                    {made.emailed
                      ? `Invite emailed to ${made.email}. The link works once and expires in 7 days.`
                      : `Invite ready for ${made.email}. No email server is set up, so copy the link and send it yourself. It works once and expires in 7 days.`}
                  </div>
                  <div className="copy-field">
                    <input
                      aria-label="Invite link"
                      readOnly
                      value={made.link}
                      onFocus={(e) => e.target.select()}
                    />
                    <button className="btn" onClick={() => copy(made.link!)}>
                      Copy
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
          <section className="card" aria-labelledby="t-waiting">
            <div className="card-head">
              <h2 id="t-waiting">Waiting to join</h2>
            </div>
            {data.invites.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No open invites.
              </p>
            ) : (
              data.invites.map((i) => (
                <div className="alert-row" key={i.id}>
                  <div>
                    <strong>{i.email}</strong>
                    <span className="cell-sub">
                      {ROLE[i.role]} · invited {relative(i.createdAt)}
                      {i.invitedBy ? ` by ${i.invitedBy}` : ""} · expires{" "}
                      {shortDate(i.expiresAt, prefs.timeZone, prefs.dateStyle)}
                    </span>
                  </div>
                  {canEdit && (
                    <div
                      className="actions"
                      style={{ justifyContent: "flex-end" }}
                    >
                      <button
                        className="btn btn-ghost btn-danger"
                        onClick={() => withdraw(i)}
                      >
                        Withdraw
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        </>
      )}
    </>
  );
}
