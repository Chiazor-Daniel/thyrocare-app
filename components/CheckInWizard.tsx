"use client";

import { useEffect, useState, useTransition } from "react";
import { saveCheckIn } from "@/app/actions";
import { SEVERITIES } from "@/lib/symptoms";

type Symptom = { code: string; label: string; side: string };

const ADVERB: Record<string, string> = { Mild: "mildly", Moderate: "moderately", Severe: "severely" };

export default function CheckInWizard({ symptoms }: { symptoms: Symptom[]; condition: string }) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [ready, setReady] = useState(false);

  // Draft survives accidental navigation; cleared once the save is accepted.
  const DRAFT = "tc-checkin-draft";
  // Draft lives in sessionStorage only on the client, so it can't seed useState
  // without breaking hydration. The wizard is replaced wholesale in M2.
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (d?.picked && typeof d.picked === "object") setPicked(d.picked);
      if (typeof d?.note === "string") setNote(d.note);
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    sessionStorage.setItem(DRAFT, JSON.stringify({ picked, note }));
  }, [ready, picked, note]);

  const toggle = (s: Symptom) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[s.code]) delete next[s.code];
      else next[s.code] = "Moderate";
      return next;
    });
  const setSeverity = (code: string, severity: string) => setPicked((p) => ({ ...p, [code]: severity }));

  const selected = symptoms.filter((s) => picked[s.code]);
  const rest = symptoms.filter((s) => !picked[s.code]);

  const save = () =>
    start(async () => {
      setError("");
      // Clear first: a server-action redirect never runs the code after the await.
      sessionStorage.removeItem(DRAFT);
      const res = await saveCheckIn(
        selected.map((s) => ({ code: s.code, label: s.label, severity: picked[s.code] })),
        note
      );
      if (res?.error) setError(res.error);
    });

  return (
    <div className="checkin">
      <section className="ci-compose">
        <h2 className="ci-scaffold">Lately I&apos;ve had</h2>
        {selected.length === 0 ? (
          <p className="ci-nothing">— nothing to add yet. Pick from the words below.</p>
        ) : (
          <ul className="ci-list">
            {selected.map((s) => (
              <li className="ci-line" key={s.code}>
                <button
                  type="button"
                  className="ci-line-name"
                  onClick={() => toggle(s)}
                  title={`Remove ${s.label}`}
                  aria-label={`Remove ${s.label}`}
                >
                  {s.label}
                  <span aria-hidden="true">×</span>
                </button>
                <span className="ci-opts" role="group" aria-label={`${s.label} severity`}>
                  {SEVERITIES.map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      className="ci-opt"
                      aria-pressed={picked[s.code] === sev}
                      onClick={() => setSeverity(s.code, sev)}
                    >
                      {ADVERB[sev]}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {note.trim() && <p className="quote ci-quote">“{note.trim()}”</p>}
      </section>

      <section className="ci-also">
        <span className="field-label">{selected.length ? "…and also" : "What’s changed lately?"}</span>
        {rest.length ? (
          <div className="ci-words">
            {rest.map((s) => (
              <button key={s.code} type="button" className="ci-word" onClick={() => toggle(s)}>
                {s.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="ci-nothing">All the listed symptoms are in your sentence.</p>
        )}
      </section>

      <label className="ci-note" htmlFor="note">
        <span className="field-label">In your own words (optional)</span>
        <textarea
          id="note"
          className="input"
          rows={3}
          maxLength={1000}
          placeholder="e.g. Felt tired by late afternoon."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>

      {error && (
        <p className="toast" role="alert">
          {error}
        </p>
      )}

      <button className="btn btn--primary btn--block" type="button" disabled={pending || !selected.length} onClick={save}>
        {pending ? "Saving…" : "Save check-in"}
      </button>
    </div>
  );
}
