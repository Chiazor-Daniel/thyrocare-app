import Link from "next/link";
import { signOut } from "@/app/actions";
import { unreadNonMessageNotificationCount } from "@/lib/notify";
import { unreadRepliesForClinician } from "@/lib/care";
import type { User } from "@/lib/session";
import LiveUpdates from "@/components/LiveUpdates";
import ClinicianNav from "@/components/ClinicianNav";
import NotificationBell from "@/components/NotificationBell";

/**
 * Shared staff chrome. `patientId` enables the grant-aware live refresh while a
 * clinician has a patient record open.
 */
export default function ClinicianHeader({ user, patientId }: { user: User; patientId?: number }) {
  const replies = unreadRepliesForClinician(user.id);
  const updates = unreadNonMessageNotificationCount(user.id);
  return (
    <>
      <header className="topbar topbar--inline-live">
        <Link className="brand" href="/clinician">ThyroCare</Link>
        <div className="topbar-side">
          <LiveUpdates inline patientId={patientId} />
          <NotificationBell href="/clinician/notifications" count={updates} />
          <form action={signOut}>
            <button className="btn btn--secondary btn--small" type="submit">Sign out</button>
          </form>
        </div>
      </header>
      <ClinicianNav messages={replies} updates={updates} />
    </>
  );
}
