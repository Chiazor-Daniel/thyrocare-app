import Link from "next/link";
import { claimInviteAction, createPatientInvite, grantShare } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { grantableClinicians } from "@/lib/access";
import InviteCreate from "@/components/InviteCreate";
import InviteClaim from "@/components/InviteClaim";
import MethodPicker from "@/components/MethodPicker";

type Method = "direct" | "code" | "claim";

export default async function NewShareAccess({
  searchParams,
}: {
  searchParams: Promise<{ method?: string; error?: string }>;
}) {
  await requirePatient();
  const sp = await searchParams;
  const clinicians = grantableClinicians();
  const method: Method | null = sp.method === "code" || sp.method === "claim" || sp.method === "direct" ? sp.method : null;

  const methods: { key: Method; label: string; hint: string }[] = [
    { key: "direct", label: "Choose a clinician", hint: "Grant access to a verified clinician already in ThyroCare." },
    { key: "code", label: "Create a code", hint: "Give a one-time code to a clinician and they claim it." },
    { key: "claim", label: "Enter a code", hint: "Use a code your clinician gave you to claim access." },
  ];

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/care/access">← Shared access</Link>
      </header>
      <h1 className="page-title">Share your record</h1>
      <p className="page-sub">
        {method
          ? "Summary information is always included; you control everything else."
          : "How would you like to connect with your clinician?"}
      </p>
      <div className="wrap wrap--read">
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}

        {!method && <MethodPicker base="/care/access/new" label="Ways to share access" methods={methods} />}

        {method && (
        <article className="sheet access-new-sheet">
          <p className="small" style={{ margin: "0 0 10px" }}>
            <Link className="link" href="/care/access/new">← Choose a different way</Link>
          </p>
          <section className="sheet-sec workflow-body">
          {method === "direct" && (
            <>
              <div className="section-head">
                <div>
                  <h2 className="section-title">Choose a clinician</h2>
                  <p className="tiny">Only active, verified clinicians at a known clinic appear here. Summary is always included.</p>
                </div>
              </div>
              {clinicians.length === 0 ? (
                <div className="empty-state">
                  <p>No verified clinician is available yet. Ask your clinic to verify the clinician, or create a one-time code instead.</p>
                  <Link className="btn btn--secondary btn--small" href="/care/access/new?method=code">Create a code</Link>
                </div>
              ) : (
                <form action={grantShare} className="form-grid">
                  <div className="field">
                    <label htmlFor="clinician">Clinician</label>
                    <select id="clinician" className="input" name="clinician" required>
                      {clinicians.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.display_name}
                          {c.title ? ` · ${c.title}` : ""}
                          {c.clinic ? ` · ${c.clinic}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <fieldset className="field choice-set">
                    <legend className="field-label">They can see</legend>
                    <p className="check check-static"><span>Summary: symptoms, doses and trends (always included)</span></p>
                    <label className="check">
                      <input type="checkbox" name="scope_labs" defaultChecked />
                      <span>Lab results</span>
                    </label>
                    <label className="check">
                      <input type="checkbox" name="scope_original_files" />
                      <span>Original lab files</span>
                    </label>
                    <label className="check">
                      <input type="checkbox" name="scope_amend" />
                      <span>Medication changes — they can update your dose schedule</span>
                    </label>
                  </fieldset>
                  <div className="field">
                    <label htmlFor="days">Access expires after</label>
                    <select id="days" className="input" name="days" defaultValue="7">
                      <option value="1">1 day</option>
                      <option value="7">7 days</option>
                      <option value="30">30 days</option>
                      <option value="90">90 days</option>
                    </select>
                  </div>
                  <div className="form-actions">
                    <button className="btn btn--primary" type="submit">Grant access</button>
                    <Link className="btn btn--ghost" href="/care/access">Cancel</Link>
                  </div>
                </form>
              )}
            </>
          )}

          {method === "code" && (
            <InviteCreate
              action={createPatientInvite}
              title="Create a one-time code"
              blurb="Give the code to your clinician. They claim it from their page; you never have to look up their account."
              allowAmend
              cta="Create code"
            />
          )}

          {method === "claim" && (
            <InviteClaim
              action={claimInviteAction}
              title="Have a code from your clinician?"
              blurb="Enter the code your clinician gave you. Access starts immediately with the scope they proposed."
              cta="Claim access"
            />
          )}
          </section>
        </article>
        )}

        <p className="small muted page-footnote">
          You can change the role, renew access or end it at any time in <Link className="link link--inline" href="/care/access">Shared access</Link>.
          The clinician can open your record only while this grant is active.
        </p>
      </div>
    </main>
  );
}
