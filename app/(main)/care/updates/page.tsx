import { markAllNotificationsRead } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { ensureGrantNotices } from "@/lib/care";
import {
  deliverPending,
  notificationsForUser,
  unreadNonMessageNotificationCount,
} from "@/lib/notify";
import { patientTimezone } from "@/lib/queries";
import NoticeList from "@/components/NoticeList";
import Toast from "@/components/Toast";

export default async function CareUpdates({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string }>;
}) {
  const u = await requirePatient();
  const tz = patientTimezone(u.id);
  const sp = await searchParams;
  ensureGrantNotices(u.id);
  void deliverPending(u.id);

  const notices = notificationsForUser(u.id, { limit: 60, excludeKinds: ["message"] });
  const totalUnread = unreadNonMessageNotificationCount(u.id);

  return (
    <main className="page">
      <header className="page-head">
        <div><h1 className="page-title">Notifications</h1></div>
        {totalUnread > 0 && (
          <form action={markAllNotificationsRead}><button className="btn btn--secondary btn--small" type="submit">Mark all as read</button></form>
        )}
      </header>
      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />

        {notices.length === 0 ? (
          <div className="blank">
            <h2>Nothing new</h2>
            <p>You are told here when someone opens your record, access is about to end, or a clinician leaves a visit note.</p>
          </div>
        ) : (
          <NoticeList role="patient" notices={notices} tz={tz} />
        )}

      </div>
    </main>
  );
}
