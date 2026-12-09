import Link from "next/link";
import PrepareSlip from "@/components/PrepareSlip";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/queries";
import type { ShareGrantRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string };

const scopeText = (g: GrantRow) => {
  try {
    const s = JSON.parse(g.scope_json).scope as string[];
    return s.map((x) => (x === "summary" ? "summary" : x === "labs" ? "lab results" : x === "amend" ? "medication changes" : "original lab files")).join(" · ");
  } catch {
    return "summary";
  }
};

export default async function Prepare() {
  const u = await requirePatient();
  const now = new Date().toISOString();
  const grants = db
    .prepare(
      `SELECT g.*, c.display_name AS clinician FROM share_grants g JOIN users c ON c.id = g.clinician_id
       WHERE g.patient_id = ? ORDER BY g.id DESC`
    )
    .all(u.id) as GrantRow[];
  const active = grants.filter((g) => !g.revoked_at && g.expires_at > now);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">
          ← Thyroid
        </Link>
        <span className="tiny">Prepare</span>
      </header>
      <h1 className="page-title">Prepare for your visit</h1>
      <p className="page-sub">One page your clinician can read in a minute. Choose what goes on it.</p>

      <div className="wrap wrap--read">
        <PrepareSlip name={u.display_name} />

        <section className="slip-share">
          <h2 className="sheet-title">Shared access</h2>
          {active.length ? (
            <ul className="slip-grants">
              {active.map((g) => (
                <li className="slip-grant" key={g.id}>
                  <b>{g.clinician}</b>
                  <span>
                    {scopeText(g)} · until {fmtDate(g.expires_at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="slip-empty">Not shared with anyone yet. A grant covers one clinician and expires on its own.</p>
          )}
          <Link className="link" href="/prepare/share">
            Manage shared access →
          </Link>
        </section>

        <p className="tiny">Signed in as {u.display_name}. Built from your own records.</p>
      </div>
    </main>
  );
}
