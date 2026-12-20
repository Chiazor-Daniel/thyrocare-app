"use client";

import { useId, useRef, useState } from "react";
import IconButton from "@/components/IconButton";

const STATUSES = ["taken", "delayed", "skipped", "missed"] as const;
const LABEL: Record<string, string> = { taken: "Taken", delayed: "Delayed", skipped: "Skipped", missed: "Missed" };

type Props = {
  eventId: number;
  current: string | null;
  recordedAt: string | null;
  action: (formData: FormData) => Promise<void>;
};

/** Today's dose: quick record, then a checked state with an Edit that asks before overwriting. */
export default function DoseResponse({ eventId, current, recordedAt, action }: Props) {
  const answered = current !== null && STATUSES.includes(current as (typeof STATUSES)[number]);
  const [editing, setEditing] = useState(!answered);
  const [pending, setPending] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  async function submit(formData: FormData) {
    setSaving(true);
    try {
      await action(formData);
      if (dialogRef.current?.open) dialogRef.current.close();
      setPending(null);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  const choose = (s: string) => {
    if (saving) return;
    if (s === current) {
      setEditing(false);
      return;
    }
    // The first answer has nothing to overwrite, so it records straight away.
    if (!answered) {
      const fd = new FormData();
      fd.set("eventId", String(eventId));
      fd.set("status", s);
      void submit(fd);
      return;
    }
    setPending(s);
    dialogRef.current?.showModal();
  };

  return (
    <>
      {editing ? (
        <div className="dose">
          <div className="seg">
            {STATUSES.map((s) => (
              <button key={s} type="button" aria-pressed={current === s} disabled={saving} onClick={() => choose(s)}>
                {LABEL[s]}
              </button>
            ))}
          </div>
          {answered && (
            <IconButton icon="x" label="Cancel" className="dose-cancel" onClick={() => setEditing(false)} />
          )}
        </div>
      ) : (
        <button
          className="dose-edit"
          type="button"
          aria-label="Edit today's dose"
          title={recordedAt ? `Recorded ${recordedAt}. Edit today's dose` : "Edit today's dose"}
          onClick={() => setEditing(true)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
            <path d="M13.5 6.5l4 4" />
          </svg>
        </button>
      )}

      <dialog
        ref={dialogRef}
        className="confirm"
        aria-labelledby={titleId}
        onClose={() => setPending(null)}
        onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}
      >
        <h2 id={titleId}>Change today&apos;s dose?</h2>
        <p>
          Today is recorded as {LABEL[current ?? ""] ?? "no response"}
          {recordedAt ? ` at ${recordedAt}` : ""}. Changing it to {LABEL[pending ?? ""] ?? "another status"} replaces that record.
        </p>
        <div className="confirm-actions">
          <button
            className="btn btn--secondary"
            type="button"
            onClick={() => {
              dialogRef.current?.close();
              setEditing(false);
            }}
          >
            Keep as is
          </button>
          <form action={submit}>
            <input type="hidden" name="eventId" value={eventId} />
            <input type="hidden" name="status" value={pending ?? ""} />
            <button className="btn btn--primary" type="submit" disabled={saving}>
              {saving ? "Saving…" : `Change to ${LABEL[pending ?? ""] ?? ""}`}
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
