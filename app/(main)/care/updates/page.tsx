import Link from "next/link";
import { markAllNotificationsRead } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { ensureGrantNotices, unreadMessages } from "@/lib/care";
import {
  deliverPending,
  notificationHref,
  notificationKindLabel,
  notificationsForUser,
  unreadNonMessageNotificationCount,
} from "@/lib/notify";
import { env } from "@/lib/env";
import CareNav from "@/components/CareNav";
import Toast from "@/components/Toast";

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function CareUpdates({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; toast?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;
  ensureGrantNotices(u.id);
  void deliverPending(u.id);

  const unreadOnly = sp.filter === "unread";
  const notices = notificationsForUser(u.id, { limit: 60, unreadOnly, excludeKinds: ["message"] });
  const totalUnread = unreadNonMessageNotificationCount(u.id);
  const careUpdates = totalUnread;
  const messagesUnread = unreadMessages(u.id);
  const deliveryNote =
    env.resendApiKey && env.notifyFrom
      ? "Email delivery is connected for new notices."
      : env.notifyWebhookUrl
        ? "Webhook delivery is connected for new notices."
        : "Email delivery is not connected for this installation. Updates stay in the app.";

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">← Thyroid</Link>
        <span className="tiny">Care</span>
      </header>
      <h1 className="page-title">Updates</h1>
      <p className="page-sub">Access changes, record views, visit notes and system alerts. Conversations live in Messages.</p>
      <div className="wrap wrap--read">
        <CareNav messages={messagesUnread} updates={careUpdates} />
        <Toast msg={sp.toast} />

        <div className="list-toolbar">
          <div className="filter-tabs" role="navigation" aria-label="Update filter">
            <Link href="/care/updates" className={!unreadOnly ? "active" : undefined} aria-current={!unreadOnly ? "page" : undefined}>
              All
            </Link>
            <Link href="/care/updates?filter=unread" className={unreadOnly ? "active" : undefined} aria-current={unreadOnly ? "page" : undefined}>
              Unread {totalUnread > 0 ? `(${totalUnread})` : ""}
            </Link>
          </div>
          {totalUnread > 0 && (
            <form action={markAllNotificationsRead}>
              <button className="btn btn--secondary btn--small" type="submit">Mark all read</button>
            </form>
          )}
        </div>

        {notices.length === 0 ? (
          <section className="sheet empty-state">
            <h2 className="section-title">{unreadOnly ? "No unread updates" : "No updates yet"}</h2>
            <p className="small muted">
              {unreadOnly ? "You are caught up." : "Access changes, record views, visit notes and system alerts will appear here."}
            </p>
            {unreadOnly && <Link className="btn btn--secondary btn--small" href="/care/updates">View all updates</Link>}
          </section>
        ) : (
          <section className="activity-list" aria-label="Updates">
            {notices.map((n) => {
              const href = notificationHref("patient", n);
              const content = (
                <>
                  <span className={`activity-dot ${n.read_at ? "read" : ""}`} aria-hidden="true" />
                  <span className="activity-main">
                    <span className="activity-meta">
                      <span className="activity-kind">{notificationKindLabel(n.kind)}</span>
                      <time dateTime={n.created_at}>{dateTime(n.created_at)}</time>
                      {!n.read_at && <span className="pill pill--info">New</span>}
                    </span>
                    <span className="activity-title">{n.title}</span>
                    <span className="activity-body">{n.body}</span>
                  </span>
                  {href && <span className="activity-arrow" aria-hidden="true">→</span>}
                </>
              );
              return href ? (
                <Link className={`activity-row ${n.read_at ? "is-read" : "is-unread"}`} href={href} key={n.id}>
                  {content}
                </Link>
              ) : (
                <div className={`activity-row ${n.read_at ? "is-read" : "is-unread"}`} key={n.id}>
                  {content}
                </div>
              );
            })}
          </section>
        )}

        <p className="tiny page-footnote">{deliveryNote} Updates never include private clinical values; open ThyroCare to view details.</p>
      </div>
    </main>
  );
}
