import Link from "next/link";
import { grantShare, revokeGrant } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import Toast from "@/components/Toast";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import type { ShareGrantRow, UserRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string };

export default async function Share({ searchParams }: { searchParams: Promise<{ toast?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const clinicians = db.prepare("SELECT id, display_name FROM users WHERE role = 'clinician'").all() as Pick<UserRow, "id" | "display_name">[];
  const grants = db
    .prepare(
      `SELECT g.*, c.display_name AS clinician FROM share_grants g JOIN users c ON c.id = g.clinician_id
       WHERE g.patient_id = ? ORDER BY g.id DESC`
    )
    .all(u.id) as GrantRow[];
  const now = new Date().toISOString();
  const status = (g: GrantRow) => (g.revoked_at ? "revoked" : g.expires_at > now ? "active" : "expired");
  const scopeText = (g: GrantRow) => {
    const names: Record<string, string> = {
      summary: "Summary",
      labs: "Lab results",
      original_files: "Original lab files",
      amend: "Medication changes",
    };
    try {
      const s = JSON.parse(g.scope_json).scope as string[];
      return s.map((x) => names[x] ?? x).join(" · ");
    } catch {
      return "—";
    }
  };

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/prepare">
          ← Prepare
        </Link>
        <span className="tiny">Sharing</span>
      </header>
      <h1 className="page-title">Shared access</h1>
      <p className="page-sub">Pick one clinician, choose what they see, set an expiry. You can revoke any time.</p>
      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />

        <form action={grantShare} className="card form-grid">
          <div className="field">
            <label htmlFor="clinician">Clinician</label>
            <select id="clinician" className="input" name="clinician" required>
              {clinicians.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <span className="field-label">They can see</span>
            <p className="check" style={{ cursor: "default" }}>
              <span>Summary: symptoms, doses and trends (always included)</span>
            </p>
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
              <span>Medication changes (they can update your dose schedule)</span>
            </label>
          </div>
          <div className="field">
            <label htmlFor="days">Access expires after</label>
            <select id="days" className="input" name="days" defaultValue="7">
              <option value="1">1 day</option>
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
            </select>
          </div>
          <button className="btn btn--primary" type="submit">
            Grant access
          </button>
        </form>

        <section className="card">
          <span className="card-title">People with access</span>
          {grants.length === 0 && <div className="empty">You haven&apos;t shared with anyone.</div>}
          {grants.map((g) => {
            const s = status(g);
            return (
              <div className="row" key={g.id} style={{ alignItems: "flex-start" }}>
                <div className="t">
                  <div className="l">{g.clinician}</div>
                  <div className="s">{scopeText(g)}</div>
                  <div className="s">
                    {s === "active" ? "Expires" : s === "revoked" ? "Revoked" : "Expired"}{" "}
                    {new Date((s === "revoked" ? g.revoked_at : g.expires_at) ?? g.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  </div>
                </div>
                <div className="stack" style={{ alignItems: "flex-end", gap: 6 }}>
                  <span className={`pill ${s === "active" ? "pill--live" : "pill--off"}`}>
                    {s === "active" ? "Active" : s === "revoked" ? "Revoked" : "Expired"}
                  </span>
                  {s === "active" && (
                    <ConfirmSubmit
                      action={revokeGrant}
                      fields={{ grantId: g.id }}
                      title={`Revoke ${g.clinician}'s access?`}
                      body="They lose the record at once. A file they already downloaded cannot be recalled."
                      confirm="Revoke access"
                      trigger="Revoke"
                      className="btn btn--danger btn--small"
                    />
                  )}
                </div>
              </div>
            );
          })}
          <p className="tiny" style={{ marginTop: 12 }}>
            Revoking cuts future access at once. The clinician&apos;s list and any open record go back to denied. A file already downloaded cannot be
            recalled.
          </p>
        </section>
      </div>
    </main>
  );
}
