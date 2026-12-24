import Link from "next/link";
import { notificationHref, notificationKindLabel, type notificationsForUser } from "@/lib/notify";
import { fmtStamp } from "@/lib/when";

/** Notices for either side of the care relationship: what happened, when, and where it leads. */
export default function NoticeList({ role, notices, tz }: { role: "patient" | "clinician"; notices: ReturnType<typeof notificationsForUser>; tz: string }) {
  return (
    <section className="activity-list" aria-label="Notifications">
      {notices.map((n) => (
        <Link className={`activity-row ${n.read_at ? "is-read" : "is-unread"}`} href={notificationHref(role, n)} key={n.id}>
          <span className={`activity-dot ${n.read_at ? "read" : ""}`} aria-hidden="true" />
          <span className="activity-main">
            <span className="activity-title">{n.title}{!n.read_at && <span className="sr-only"> (new)</span>}</span>
            <span className="activity-body">{n.body}</span>
            <span className="activity-meta">
              {notificationKindLabel(n.kind)}, <time dateTime={n.created_at}>{fmtStamp(n.created_at, tz)}</time>
            </span>
          </span>
          <span className="activity-arrow" aria-hidden="true">→</span>
        </Link>
      ))}
    </section>
  );
}
