"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CheckInWizard from "@/components/CheckInWizard";
import { SYMPTOMS } from "@/lib/symptoms";

/** Desktop opens the wizard in the side panel; phones go to the full page. */
export default function StartCheckIn({ condition, medication, voice }: { condition: "hypo" | "hyper"; medication: string | null; voice: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const list = SYMPTOMS.filter((s) => s.side === "common" || s.side === condition);

  if (!open) {
    return (
      <button
        className="cta"
        type="button"
        onClick={() => (matchMedia("(min-width: 900px)").matches ? setOpen(true) : router.push("/check-in"))}
      >
        Start check-in
      </button>
    );
  }

  return (
    <div className="checkin-sheet" role="dialog" aria-label="Check-in">
      <div className="spread" style={{ marginBottom: 10 }}>
        <span className="card-title" style={{ margin: 0 }}>
          How are you feeling?
        </span>
        <button className="link" type="button" onClick={() => setOpen(false)}>
          ← Back
        </button>
      </div>
      <CheckInWizard symptoms={list} medication={medication} voice={voice} />
    </div>
  );
}
