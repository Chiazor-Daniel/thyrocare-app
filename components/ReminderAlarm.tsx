"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Rings at the dose time, or at the snoozed time, on whichever page is open. */
export default function ReminderAlarm({ at, open, text }: { at: string | null; /** Still waiting for an answer. */ open: boolean; text: string }) {
  const router = useRouter();
  const [rangFor, setRangFor] = useState("");

  useEffect(() => {
    if (!at) return;
    const wait = new Date(at).getTime() - Date.now();
    if (wait <= 0) return;
    const id = setTimeout(() => {
      setRangFor(at);
      router.refresh();
      try {
        if (Notification.permission === "granted") new Notification("ThyroCare", { body: text, tag: at });
      } catch {} // Android browsers refuse page notifications; the banner still shows
    }, wait);
    return () => clearTimeout(id);
  }, [at, text, router]);

  // `at` is null again once the time has passed, so the banner depends on what rang, not on `at`.
  if (!rangFor || !open) return null;
  return (
    <div className="alarm" role="alert">
      <span>{text}</span>
      <Link className="btn btn--primary btn--small" href="/thyroid" onClick={() => setRangFor("")}>Answer</Link>
      <button type="button" className="btn btn--ghost" onClick={() => setRangFor("")}>Later</button>
    </div>
  );
}
