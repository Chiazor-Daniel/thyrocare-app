"use client";

import { useId, useRef, useState } from "react";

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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  async function submit(formData: FormData) {
    setEditing(false);
    setPending(null);
    await action(formData);
  }

  const choose = (s: string) => {
    if (s === current) {
      setEditing(false);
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
              <button key={s} type="button" aria-pressed={current === s} onClick={() => choose(s)}>
                {LABEL[s]}
              </button>
            ))}
          </div>
          {answered && (
            <button className="dose-cancel" type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
        </div>
      ) : (
        <div className="dose dose--recorded">
          <span className="dose-state">
            <span className={`pill pill--${current ?? "unanswered"}`}>
              {current === "taken" && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              )}
              {LABEL[current ?? ""] ?? "No response recorded"}
            </span>
            <span className="small">{recordedAt ? `Recorded ${recordedAt}` : "Recorded"}</span>
          </span>
          <button className="btn btn--ghost btn--small" type="button" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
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
            <button className="btn btn--primary" type="submit">
              Change to {LABEL[pending ?? ""] ?? ""}
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
