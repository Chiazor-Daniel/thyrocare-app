import BottomTabs from "@/components/BottomTabs";
import NotificationBell from "@/components/NotificationBell";
import { unreadRepliesForClinician } from "@/lib/care";
import { unreadNonMessageNotificationCount } from "@/lib/notify";
import { requireClinician } from "@/lib/session";

export default async function ClinicianLayout({ children }: { children: React.ReactNode }) {
  const u = await requireClinician();
  return (
    <div className="shell shell--clinician">
      <NotificationBell href="/clinician/notifications" count={unreadNonMessageNotificationCount(u.id)} className="bell--fixed" />
      <div className="shell-main">{children}</div>
      <BottomTabs name={u.display_name} role={u.role} badges={{ "/clinician/messages": unreadRepliesForClinician(u.id) }} />
    </div>
  );
}
