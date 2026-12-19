import Link from "next/link";
import { requireClinician } from "@/lib/session";
import { db } from "@/lib/db";
import { messagesForClinician, unreadForClinician } from "@/lib/care";
import ClinicianHeader from "@/components/ClinicianHeader";
import Toast from "@/components/Toast";
import type { Scope } from "@/lib/access";

type Row = { patient_id: number; display_name: string; scope_json: string };
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default async function ClinicianMessages({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requireClinician();
  const sp = await searchParams;
  const rows = db
    .prepare(
      `SELECT p.id AS patient_id, p.display_name, g.scope_json
       FROM share_grants g JOIN users p ON p.id = g.patient_id
       WHERE g.clinician_id = ? AND g.revoked_at IS NULL AND g.expires_at > ? ORDER BY g.id DESC`
    )
    .all(u.id, new Date().toISOString()) as Row[];
  const threads = rows
    .filter((r) => {
      try {
        return (JSON.parse(r.scope_json).scope as Scope[]).includes("summary");
      } catch {
        return false;
      }
    })
    .map((r) => {
      const msgs = messagesForClinician(r.patient_id, u.id, 1);
      const last = msgs[msgs.length - 1];
      return { ...r, last, unread: unreadForClinician(r.patient_id, u.id) };
    })
    .sort((a, b) => b.unread - a.unread || (b.last?.created_at ?? "").localeCompare(a.last?.created_at ?? ""));

  return (
    <main className="page">
      <ClinicianHeader user={u} />
      <h1 className="page-title">Messages</h1>
      <p className="page-sub">Shared patients and their replies. Open a conversation to read the thread or start a new one.</p>
      <div className="wrap wrap--wide">
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <section className="sheet message-list" aria-label="Patient conversations">
          {threads.length === 0 && (
            <div className="empty-state">
              <h2 className="section-title">No shared records yet</h2>
              <p className="small muted">Messages appear here once a patient shares a record with you.</p>
              <Link className="btn btn--primary btn--small" href="/clinician/invite">Invite or claim a record</Link>
            </div>
          )}
          {threads.map((t) => (
            <Link key={t.patient_id} href={`/clinician/patients/${t.patient_id}?tab=messages`} className="message-row">
              <span className="message-row-main">
                <strong>{t.display_name}</strong>
                <small>{t.last ? (t.last.sender_role === "patient" ? "Patient: " : "You: ") + t.last.body : "No messages yet"}</small>
              </span>
              <span className="message-row-side">
                {t.last && <small>{shortDate(t.last.created_at)}</small>}
                {t.unread > 0 && <span className="pill pill--info">{t.unread} new</span>}
                <span aria-hidden="true">→</span>
              </span>
            </Link>
          ))}
        </section>
      </div>
    </main>
  );
}
