"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Refreshes the server-rendered record when the patient's grant starts or stops. */
export default function AccessWatcher({ patientId, allowed }: { patientId: number; allowed: boolean }) {
  const router = useRouter();
  const current = useRef(allowed);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      try {
        const res = await fetch(`/api/clinician/access?patientId=${patientId}`, { cache: "no-store" });
        const data = (await res.json()) as { allowed?: boolean };
        if (!stop && typeof data.allowed === "boolean" && data.allowed !== current.current) {
          current.current = data.allowed;
          router.refresh();
        }
      } catch {
        // ignore transient failures; access is re-checked on the next tick
      }
    };
    const id = setInterval(check, 3000);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [patientId, router]);
  return null;
}
