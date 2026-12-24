import { markAllNotificationsRead } from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { deliverPending, notificationsForUser, unreadNonMessageNotificationCount } from "@/lib/notify";
import { clinicianTimezone } from "@/lib/queries";
import NoticeList from "@/components/NoticeList";
import Toast from "@/components/Toast";

export default async function ClinicianUpdates({ searchParams }: { searchParams: Promise<{ toast?: string }> }) {
  const u = await requireClinician();
  const sp = await searchParams;
  void deliverPending(u.id);
  const notices = notificationsForUser(u.id, { limit: 60, excludeKinds: ["message"] });

  return (
    <main className="page">
      <header className="page-head">
        <div><h1 className="page-title">Notifications</h1></div>
        {unreadNonMessageNotificationCount(u.id) > 0 && (
          <form action={markAllNotificationsRead}><button className="btn btn--secondary btn--small" type="submit">Mark all as read</button></form>
        )}
      </header>
      <div className="wrap">
        <Toast msg={sp.toast} />
        {notices.length === 0 ? (
          <div className="blank">
            <h2>Nothing new</h2>
            <p>You are told here when a patient shares, extends or ends access, or books a visit with you.</p>
          </div>
        ) : (
          <NoticeList role="clinician" notices={notices} tz={clinicianTimezone(u.id)} />
        )}
      </div>
    </main>
  );
}
