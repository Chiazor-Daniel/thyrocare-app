import Link from "next/link";
import { cancelShareInvite, claimInviteAction, createClinicianInvite } from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { isGrantableClinician } from "@/lib/access";
import { openInvites } from "@/lib/care";
import InviteCreate from "@/components/InviteCreate";
import InviteClaim from "@/components/InviteClaim";
import { clinicianTimezone } from "@/lib/queries";
import { fmtStamp } from "@/lib/when";
import Toast from "@/components/Toast";
import MethodPicker from "@/components/MethodPicker";

export default async function ClinicianInvite({
  searchParams,
}: {
  searchParams: Promise<{ method?: string; toast?: string }>;
}) {
  const u = await requireClinician();
  const sp = await searchParams;
  const canInvite = isGrantableClinician(u.id);
  const invites = openInvites(u.id);
  const method = sp.method === "claim" || (sp.method === "invite" && canInvite) ? sp.method : null;

  const title = method === "invite" ? "Create a code for a patient" : method === "claim" ? "Enter a patient's code" : "Add a patient";
  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back" href={method ? "/clinician/invite" : "/clinician"}>← {method ? "Other ways to connect" : "Patients"}</Link>
          <h1 className="page-title">{title}</h1>
        </div>
      </header>
      <div className="wrap wrap--form">
        <Toast msg={sp.toast} />
        {!method && (
          <MethodPicker
            base="/clinician/invite"
            label="Connection methods"
            methods={[
              { key: "claim", label: "My patient gave me a code", hint: "Type it in and their record joins your list." },
              { key: "invite", label: "Create a code for my patient", hint: canInvite ? "They enter it in ThyroCare to share with you." : "Your clinic administrator has to verify you first.", disabled: !canInvite },
            ]}
          />
        )}
        {method === "invite" && <InviteCreate action={createClinicianInvite} who="You" proposed />}
        {method === "claim" && <InviteClaim action={claimInviteAction} after="The patient already chose what you see and for how long." cta="Open the record" />}

        {invites.length > 0 && (
          <section aria-labelledby="unclaimed-codes-heading">
            <h2 id="unclaimed-codes-heading" className="section-title">Codes not used yet</h2>
            {invites.map((i) => (
              <div className="row" key={i.id}>
                <div className="t">
                  <div className="l">{i.days === 1 ? "1 day" : `${i.days} days`} of access</div>
                  <div className="s">Expires {fmtStamp(i.expires_at, clinicianTimezone(u.id))}</div>
                </div>
                <form action={cancelShareInvite}>
                  <input type="hidden" name="inviteId" value={i.id} />
                  <button className="btn btn--secondary btn--small" type="submit">Cancel code</button>
                </form>
              </div>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
