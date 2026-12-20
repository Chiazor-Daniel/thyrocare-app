import Link from "next/link";
import { cancelShareInvite, claimInviteAction, createClinicianInvite } from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { isGrantableClinician } from "@/lib/access";
import { openInvites } from "@/lib/care";
import ClinicianHeader from "@/components/ClinicianHeader";
import InviteCreate from "@/components/InviteCreate";
import InviteClaim from "@/components/InviteClaim";
import Toast from "@/components/Toast";
import MethodPicker from "@/components/MethodPicker";

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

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

  return (
    <main className="page">
      <ClinicianHeader user={u} />
      <h1 className="page-title">Invite or claim a record</h1>
      <p className="page-sub">Connect with a patient using a one-time code. The patient sets the scope and expiry.</p>
      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        {!method && (
          <MethodPicker
            base="/clinician/invite"
            label="Connection methods"
            methods={[
              { key: "invite", label: "Invite a patient", hint: canInvite ? "Create a code the patient claims to share their record with you." : "Needs clinic verification first.", disabled: !canInvite },
              { key: "claim", label: "Claim a patient code", hint: "Enter a code the patient gave you." },
            ]}
          />
        )}

        {(method || invites.length > 0) && (
        <article className="sheet">
        {method && (
          <p className="small" style={{ margin: "0 0 10px" }}>
            <Link className="link" href="/clinician/invite">← Choose a different way</Link>
          </p>
        )}

        {method && (
        <section className="sheet-sec workflow-body">
          {method === "invite" ? (
            canInvite ? (
              <InviteCreate
                action={createClinicianInvite}
                title="Create a patient code"
                blurb="Give the code to the patient in person or through your usual channel."
                cta="Create patient code"
              />
            ) : (
              <div className="empty-state">
                <h2 className="section-title">Verification needed</h2>
                <p className="small muted">A clinic administrator must verify your registration before you can invite patients. You can still claim a code a patient gives you.</p>
                <Link className="btn btn--secondary btn--small" href="/clinician/invite?method=claim">Claim a code instead</Link>
              </div>
            )
          ) : (
            <InviteClaim
              action={claimInviteAction}
              title="Claim a patient code"
              blurb="The patient sets the scope and expiry. Once claimed, the shared record appears in your worklist."
              cta="Claim the record"
            />
          )}
        </section>
        )}

        {invites.length > 0 && (
          <section className="sheet-sec" aria-labelledby="unclaimed-codes-heading">
            <div className="section-head">
              <div>
                <h2 id="unclaimed-codes-heading" className="section-title">Unclaimed codes</h2>
                <p className="tiny">Single use, valid for 48 hours. The code itself cannot be shown again.</p>
              </div>
              <span className="count-badge">{invites.length}</span>
            </div>
            {invites.map((i) => (
              <div className="row" key={i.id}>
                <div className="t">
                  <div className="l">{i.days} day{i.days === 1 ? "" : "s"} of access</div>
                  <div className="s">Valid until {shortDate(i.expires_at)}</div>
                </div>
                <form action={cancelShareInvite}>
                  <input type="hidden" name="inviteId" value={i.id} />
                  <button className="btn btn--secondary btn--small" type="submit">Cancel</button>
                </form>
              </div>
            ))}
          </section>
        )}
        </article>
        )}
      </div>
    </main>
  );
}
