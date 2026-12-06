import BottomTabs from "@/components/BottomTabs";
import LiveUpdates from "@/components/LiveUpdates";
import { requirePatient } from "@/lib/session";

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const u = await requirePatient();
  return (
    <div className="shell">
      <div className="shell-main">{children}</div>
      <LiveUpdates />
      <BottomTabs name={u.display_name} role={u.role} />
    </div>
  );
}
