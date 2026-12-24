"use client";

import { useId, useRef, useState } from "react";
import Icon from "@/components/Icon";
import IconButton from "@/components/IconButton";

const STATUSES = ["taken", "delayed", "skipped", "missed"] as const;
const LABEL: Record<string, string> = { taken: "Taken", delayed: "Took it late", skipped: "Skipped it", missed: "Missed it" };
const NOUN: Record<string, string> = { taken: "taken", delayed: "taken late", skipped: "skipped", missed: "missed" };
const OTHER = STATUSES.filter((s) => s !== "taken");

type Props = {
  eventId: number;
  current: string | null;
  recordedAt: string | null;
  action: (formData: FormData) => Promise<void>;
  /** The dose time has passed and nobody has answered: this is the thing to do now. */
  due?: boolean;
};

/** Today's dose: quick record, then a checked state with an Edit that asks before overwriting. */
export default function DoseResponse({ eventId, current, recordedAt, action, due = false }: Props) {
  const answered = current !== null && STATUSES.includes(current as (typeof STATUSES)[number]);
  const [editing, setEditing] = useState(!answered);
  const [other, setOther] = useState(false);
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
          {!answered && (
            <div className="dose-main">
              <button type="button" className={`btn ${due ? "btn--primary" : "btn--secondary"}`} disabled={saving} onClick={() => choose("taken")}>
                <Icon name="check" size={18} /> {saving ? "Saving…" : "Mark as taken"}
              </button>
              <button type="button" className="btn btn--ghost" aria-expanded={other} disabled={saving} onClick={() => setOther((o) => !o)}>
                Something else
              </button>
            </div>
          )}
          {(answered || other) && (
            <div className="dose-other">
              {(answered ? STATUSES : OTHER).map((s) => (
                <button key={s} type="button" className="chip-btn" aria-pressed={current === s} disabled={saving} onClick={() => choose(s)}>
                  {LABEL[s]}
                </button>
              ))}
              {answered && <IconButton icon="x" label="Keep it as it is" onClick={() => setEditing(false)} />}
            </div>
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
          Today is recorded as {NOUN[current ?? ""] ?? "not answered"}
          {recordedAt ? ` at ${recordedAt}` : ""}. The new answer replaces it.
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
              {saving ? "Saving…" : `Change to ${NOUN[pending ?? ""] ?? ""}`}
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
