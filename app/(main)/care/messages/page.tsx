import Link from "next/link";
import { markPatientMessagesRead, replyToClinicianAction } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import {
  daysLeftLabel,
  grantStatus,
  messagesForPatient,
  messagesForPatientThread,
  unreadMessages,
  unreadMessagesForThread,
  type MessageRow,
} from "@/lib/care";
import { unreadNonMessageNotificationCount } from "@/lib/notify";
import CareNav from "@/components/CareNav";
import Toast from "@/components/Toast";
import type { ShareGrantRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string; title: string | null };
type Thread = {
  clinicianId: number;
  name: string;
  title: string | null;
  active: boolean;
  expiresAt?: string;
  unread: number;
  lastAt: string;
};

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default async function CareMessages({
  searchParams,
}: {
  searchParams: Promise<{ clinician?: string; toast?: string; error?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;

  const grants = db
    .prepare(
      `SELECT g.*, c.display_name AS clinician, cp.title AS title
       FROM share_grants g
       JOIN users c ON c.id = g.clinician_id
       LEFT JOIN clinician_profiles cp ON cp.user_id = g.clinician_id
       WHERE g.patient_id = ? ORDER BY g.id DESC`
    )
    .all(u.id) as GrantRow[];
  const active = grants.filter((g) => grantStatus(g) === "active");
  const messages = messagesForPatient(u.id, 100);

  const threads = new Map<number, Thread>();
  for (const g of active) {
    if (!threads.has(g.clinician_id)) {
      threads.set(g.clinician_id, {
        clinicianId: g.clinician_id,
        name: g.clinician,
        title: g.title,
        active: true,
        expiresAt: g.expires_at,
        unread: unreadMessagesForThread(u.id, g.clinician_id),
        lastAt: g.created_at,
      });
    }
  }
  for (const m of messages) {
    const existing = threads.get(m.clinician_id);
    if (existing) {
      if (m.created_at > existing.lastAt) existing.lastAt = m.created_at;
    } else {
      threads.set(m.clinician_id, {
        clinicianId: m.clinician_id,
        name: m.clinician,
        title: m.clinician_title,
        active: false,
        unread: m.sender_role === "clinician" && !m.read_at ? 1 : 0,
        lastAt: m.created_at,
      });
    }
  }
  // Recompute once after merging active grants and earlier history.
  for (const t of threads.values()) t.unread = unreadMessagesForThread(u.id, t.clinicianId);

  const list = [...threads.values()].sort((a, b) => {
    if (a.unread !== b.unread) return b.unread - a.unread;
    if (a.active !== b.active) return a.active ? -1 : 1;
    return b.lastAt.localeCompare(a.lastAt);
  });
  const requestedId = Number(sp.clinician);
  const selected = list.find((t) => t.clinicianId === requestedId) ?? list.find((t) => t.unread > 0) ?? list[0];
  const selectedMessages: MessageRow[] = selected ? messagesForPatientThread(u.id, selected.clinicianId, 100) : [];
  const totalUnread = unreadMessages(u.id);
  const updatesUnread = unreadNonMessageNotificationCount(u.id);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">← Thyroid</Link>
        <span className="tiny">Care</span>
      </header>
      <h1 className="page-title">Messages</h1>
      <p className="page-sub">Conversations with your care team. Record access changes and system activity live in Updates.</p>
      <div className="wrap wrap--read">
        <CareNav messages={totalUnread} updates={updatesUnread} />
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}

        {list.length === 0 ? (
          <section className="sheet empty-state">
            <h2 className="section-title">No conversations yet</h2>
            <p className="small muted">When you share access with a clinician, you can message each other here.</p>
            <Link className="btn btn--primary" href="/care/access/new">Share your record</Link>
          </section>
        ) : (
          <>
            {list.length > 1 && (
              <nav className="thread-tabs" aria-label="Conversations">
                {list.map((t) => (
                  <Link
                    key={t.clinicianId}
                    href={`/care/messages?clinician=${t.clinicianId}`}
                    className={selected?.clinicianId === t.clinicianId ? "active" : undefined}
                    aria-current={selected?.clinicianId === t.clinicianId ? "page" : undefined}
                  >
                    {t.name}
                    {t.unread > 0 && <span className="nav-count" aria-label={`${t.unread} unread`}>{t.unread}</span>}
                  </Link>
                ))}
              </nav>
            )}

            {selected && (
              <article className="sheet conversation" aria-labelledby="conversation-heading">
                <header className="conversation-head">
                  <div>
                    <h2 id="conversation-heading" className="section-title">{selected.name}</h2>
                    <p className="tiny">
                      {selected.title ? `${selected.title} · ` : ""}
                      {selected.active && selected.expiresAt
                        ? `${daysLeftLabel(selected.expiresAt)} · shared access active`
                        : "Shared access has ended — history is still readable"}
                    </p>
                  </div>
                  {selected.unread > 0 && (
                    <form action={markPatientMessagesRead}>
                      <input type="hidden" name="clinicianId" value={selected.clinicianId} />
                      <button className="btn btn--secondary btn--small" type="submit">
                        Mark {selected.unread} read
                      </button>
                    </form>
                  )}
                </header>

                <div className="thread" role="log" aria-label={`Conversation with ${selected.name}`}>
                  {selectedMessages.length === 0 && (
                    <p className="empty-state small muted">No messages yet. Write the first note below.</p>
                  )}
                  {selectedMessages.map((m) => (
                    <article key={m.id} className={`message ${m.sender_role === "patient" ? "outgoing" : "incoming"}`}>
                      <div className="message-meta">
                        <span>{m.sender_role === "patient" ? "You" : selected.name}</span>
                        <time dateTime={m.created_at} title={fmtDay(m.created_at)}>{fmtDateTime(m.created_at)}</time>
                        {m.sender_role === "patient" && <span>{m.read_at ? "read" : "sent"}</span>}
                        {m.sender_role === "clinician" && !m.read_at && <span className="pill pill--info">New</span>}
                      </div>
                      <p className="message-body">{m.body}</p>
                    </article>
                  ))}
                </div>

                {selected.active ? (
                  <form action={replyToClinicianAction} className="form-grid reply-form">
                    <input type="hidden" name="clinicianId" value={selected.clinicianId} />
                    <div className="field">
                      <label htmlFor="reply-body">Reply to {selected.name}</label>
                      <textarea
                        id="reply-body"
                        className="input"
                        name="body"
                        rows={3}
                        maxLength={2000}
                        required
                        placeholder="Ask a question or add context…"
                      />
                      <span className="form-help">Messages are private to this conversation. Urgent symptoms need direct clinical or emergency care.</span>
                    </div>
                    <div className="form-actions">
                      <button className="btn btn--primary" type="submit">Send reply</button>
                    </div>
                  </form>
                ) : (
                  <p className="closed-note">Replies are closed because this grant has ended. <Link className="link link--inline" href="/care/access/new">Share access again</Link> to reopen messaging.</p>
                )}
              </article>
            )}
          </>
        )}
      </div>
    </main>
  );
}
