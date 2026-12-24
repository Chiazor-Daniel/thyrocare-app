import BottomTabs from "@/components/BottomTabs";
import LiveUpdates from "@/components/LiveUpdates";
import ReminderAlarm from "@/components/ReminderAlarm";
import NotificationBell from "@/components/NotificationBell";
import { db } from "@/lib/db";
import { unreadMessages } from "@/lib/care";
import { unreadNonMessageNotificationCount } from "@/lib/notify";
import { getDoseToday, getMedication, patientTimezone } from "@/lib/queries";
import { alarmAt } from "@/lib/schedule";
import { requirePatient } from "@/lib/session";

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const u = await requirePatient();
  const pendingLabs = (
    db
      .prepare("SELECT count(*) AS c FROM lab_reports WHERE patient_id = ? AND extraction_status != 'confirmed'")
      .get(u.id) as { c: number }
  ).c;
  const updates = unreadNonMessageNotificationCount(u.id);
  const badges: Record<string, number> = {
    "/records": pendingLabs,
    "/care/messages": unreadMessages(u.id),
    "/care/updates": updates,
  };
  const med = getMedication(u.id);
  const dose = med ? getDoseToday(u.id) : undefined;
  return (
    <div className="shell">
      <NotificationBell href="/care/updates" count={updates} className="bell--fixed" />
      <div className="shell-main">{children}</div>
      {med && dose && <ReminderAlarm at={alarmAt(dose, patientTimezone(u.id))} open={dose.response_status === "unanswered"} text={`Time for your ${med.name} ${med.dose_value} ${med.dose_unit}`} />}
      <LiveUpdates />
      <BottomTabs name={u.display_name} role={u.role} badges={badges} />
    </div>
  );
}
