import Link from "next/link";
import CheckInWizard from "@/components/CheckInWizard";
import { voiceAvailable } from "@/lib/deepgram";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { SYMPTOMS } from "@/lib/symptoms";
import { getMedication, fmtDate } from "@/lib/queries";

export default async function CheckIn() {
  const u = await requirePatient();
  const profile = db.prepare("SELECT condition, language FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string; language?: string };
  const condition = profile?.condition === "hyper" ? "hyper" : "hypo";
  const list = SYMPTOMS.filter((s) => s.side === "common" || s.side === condition);
  const med = getMedication(u.id);
  const last = db
    .prepare("SELECT captured_at FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at DESC LIMIT 1")
    .get(u.id) as { captured_at: string } | undefined;

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">
          ← Thyroid
        </Link>
      </header>
      <h1 className="page-title">How are you feeling?</h1>
      <p className="page-sub">Tap what applies. One sentence is enough.</p>
      <div className="wrap wrap--read wrap--aside">
        <div>
          <CheckInWizard symptoms={list} medication={med?.name ?? null} voice={voiceAvailable()} lang={profile?.language ?? "en"} />
        </div>
        <aside className="aside aside--desktop" aria-label="About check-ins">
          <div className="aside-block">
            <h2>Last check-in</h2>
            <p>{last ? fmtDate(last.captured_at) : "This is your first one."}</p>
          </div>
          <div className="aside-block">
            <h2>When to get help now</h2>
            <p>Chest pain, fainting or severe breathlessness: call your local emergency number.</p>
            <p>On thiamazole or carbimazole, fever, sore throat or mouth ulcers need a same-day call to your clinician.</p>
          </div>
          <div className="aside-block">
            <h2>What happens next</h2>
            <p>Your check-in is saved to your journal. It is shared only if you choose to share. ThyroCare does not contact anyone for you.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
