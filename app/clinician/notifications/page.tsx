import Link from "next/link";
import { markAllNotificationsRead } from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { deliverPending, notificationsForUser, notificationHref, notificationKindLabel, unreadNonMessageNotificationCount } from "@/lib/notify";
import ClinicianHeader from "@/components/ClinicianHeader";
import Toast from "@/components/Toast";

const dateTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function ClinicianUpdates({ searchParams }: { searchParams: Promise<{ filter?: string; toast?: string }> }) {
  const u = await requireClinician();
  const sp = await searchParams;
  void deliverPending(u.id);
  const unreadOnly = sp.filter === "unread";
  const notices = notificationsForUser(u.id, { limit: 60, unreadOnly, excludeKinds: ["message"] });
  const unread = unreadNonMessageNotificationCount(u.id);

  return (
    <main className="page">
      <ClinicianHeader user={u} />
      <h1 className="page-title">Updates</h1>
      <p className="page-sub">Access changes, scheduled visits and system notices. Patient conversations live in Messages.</p>
      <div className="wrap wrap--wide">
        <Toast msg={sp.toast} />
        <div className="list-toolbar">
          <div className="filter-tabs" role="navigation" aria-label="Update filter">
            <Link href="/clinician/notifications" className={!unreadOnly ? "active" : undefined} aria-current={!unreadOnly ? "page" : undefined}>All</Link>
            <Link href="/clinician/notifications?filter=unread" className={unreadOnly ? "active" : undefined} aria-current={unreadOnly ? "page" : undefined}>
              Unread {unread > 0 ? `(${unread})` : ""}
            </Link>
          </div>
          {unread > 0 && (
            <form action={markAllNotificationsRead}>
              <button className="btn btn--secondary btn--small" type="submit">Mark all read</button>
            </form>
          )}
        </div>
        {notices.length === 0 ? (
          <section className="sheet empty-state">
            <h2 className="section-title">{unreadOnly ? "No unread updates" : "No updates yet"}</h2>
            <p className="small muted">{unreadOnly ? "You are caught up." : "Patient activity and access notices will appear here."}</p>
            {unreadOnly && <Link className="btn btn--secondary btn--small" href="/clinician/notifications">View all updates</Link>}
          </section>
        ) : (
          <section className="activity-list" aria-label="Updates">
            {notices.map((n) => {
              const href = notificationHref("clinician", n);
              return (
                <Link className={`activity-row ${n.read_at ? "is-read" : "is-unread"}`} href={href} key={n.id}>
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
                  <span className="activity-arrow" aria-hidden="true">→</span>
                </Link>
              );
            })}
          </section>
        )}
      </div>
    </main>
  );
}
