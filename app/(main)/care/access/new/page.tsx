import Link from "next/link";
import { claimInviteAction, createPatientInvite, grantShare } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { grantableClinicians } from "@/lib/access";
import InviteCreate from "@/components/InviteCreate";
import InviteClaim from "@/components/InviteClaim";
import ShareFields from "@/components/ShareFields";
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
    { key: "direct", label: "Choose from verified clinicians", hint: "For a clinic that already uses ThyroCare." },
    { key: "code", label: "Give them a code", hint: "You create it, they type it in. Good for a visit in person." },
    { key: "claim", label: "I have a code from my clinician", hint: "Type it in and access starts." },
  ];
  const title = method === "direct" ? "Share your record" : method === "code" ? "Create a one-time code" : method === "claim" ? "Enter your clinician's code" : "Share your record";

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back" href={method ? "/care/access/new" : "/care/access"}>← {method ? "Other ways to share" : "Sharing"}</Link>
          <h1 className="page-title">{title}</h1>
        </div>
      </header>
      <div className="wrap wrap--read wrap--form">
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        {!method && <MethodPicker base="/care/access/new" label="Ways to share access" methods={methods} />}

        {method === "direct" && (clinicians.length === 0 ? (
          <div className="blank">
            <h2>No verified clinician here yet</h2>
            <p>Give yours a one-time code instead. It works as soon as they have an account.</p>
            <Link className="btn btn--primary" href="/care/access/new?method=code">Create a code</Link>
          </div>
        ) : (
          <form action={grantShare} className="form-flow">
            {clinicians.length <= 5 ? (
              <fieldset className="choice-set">
                <legend>Who</legend>
                {clinicians.map((c, i) => (
                  <label className="toggle" key={c.id}>
                    <span><b>{c.display_name}</b><small>{[c.title, c.clinic].filter(Boolean).join(", ")}</small></span>
                    <input type="radio" name="clinician" value={c.id} defaultChecked={i === 0} required />
                  </label>
                ))}
              </fieldset>
            ) : (
              <div className="field">
                <label htmlFor="clinician">Who</label>
                <select id="clinician" className="input" name="clinician" required>
                  {clinicians.map((c) => (
                    <option key={c.id} value={c.id}>{[c.display_name, c.clinic].filter(Boolean).join(", ")}</option>
                  ))}
                </select>
              </div>
            )}
            <ShareFields names={{ labs: "scope_labs", files: "scope_original_files", amend: "scope_amend" }} who={clinicians.length === 1 ? clinicians[0]!.display_name : "They"} />
            <button className="btn btn--primary btn--block" type="submit">Share my record</button>
          </form>
        ))}
        {method === "code" && <InviteCreate action={createPatientInvite} who="Whoever uses the code" allowAmend />}
        {method === "claim" && <InviteClaim action={claimInviteAction} after="Access starts at once, with what your clinician asked for. You can end it any time." cta="Share my record" />}
      </div>
    </main>
  );
}
