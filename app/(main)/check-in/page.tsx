import Link from "next/link";
import CheckInWizard from "@/components/CheckInWizard";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { SYMPTOMS } from "@/lib/symptoms";
import { getMedication } from "@/lib/queries";

export default async function CheckIn() {
  const u = await requirePatient();
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string };
  const condition = profile?.condition === "hyper" ? "hyper" : "hypo";
  const list = SYMPTOMS.filter((s) => s.side === "common" || s.side === condition);
  const med = getMedication(u.id);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">
          ← Thyroid
        </Link>
        <span className="tiny">Check-in</span>
      </header>
      <h1 className="page-title">How are you feeling?</h1>
      <p className="page-sub">Tap what applies. One sentence is enough.</p>
      <div className="wrap wrap--read">
        <CheckInWizard symptoms={list} medication={med?.name ?? null} />
      </div>
    </main>
  );
}
