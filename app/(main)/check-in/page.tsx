import Link from "next/link";
import CheckInWizard from "@/components/CheckInWizard";
import { voiceAvailable } from "@/lib/deepgram";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { SYMPTOMS } from "@/lib/symptoms";
import { getMedication } from "@/lib/queries";

export default async function CheckIn() {
  const u = await requirePatient();
  const profile = db.prepare("SELECT condition, language FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string; language?: string };
  const condition = profile?.condition === "hyper" ? "hyper" : "hypo";
  const list = SYMPTOMS.filter((s) => s.side === "common" || s.side === condition);
  const med = getMedication(u.id);

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back" href="/thyroid">← Home</Link>
          <h1 className="page-title">How are you feeling?</h1>
        </div>
      </header>
      <div className="wrap wrap--read">
        <p className="urgent-line">Chest pain, fainting or trouble breathing right now? <a href="tel:112">Call 112</a> or your local emergency number.</p>
        <CheckInWizard symptoms={list} medication={med?.name ?? null} voice={voiceAvailable()} lang={profile?.language ?? "en"} />
      </div>
    </main>
  );
}
