"use client";

import { useEffect, useState, useTransition } from "react";
import { saveCheckIn } from "@/app/actions";
import { SEVERITIES } from "@/lib/symptoms";
import { t } from "@/lib/i18n";
import IconButton from "@/components/IconButton";
import VoiceCapture from "@/components/VoiceCapture";
import type { VoiceSuggestion } from "@/lib/voice";
import { assessRedFlags, RED_FLAG_LABEL } from "@/lib/red-flags";

type Symptom = { code: string; label: string; side: string };

const ONSET = ["Today", "This week", "Over 2 weeks"];
const DURATION = ["Less than a day", "A few days", "Over a week"];
const TREND = ["Better", "About the same", "Worse"];
const MED_RELATION = ["Before my dose", "After my dose", "Unsure", "Not related"];
const DRAFT = "tc-checkin-draft";

type Draft = {
  picked: Record<string, string>;
  otherText: string;
  none: boolean;
  step: 1 | 2 | 3;
  onset: Record<string, string>;
  duration: Record<string, string>;
  trend: Record<string, string>;
  context: string;
  medRelationship: string;
  voice: boolean;
};

const EMPTY: Draft = {
  picked: {},
  otherText: "",
  none: false,
  step: 1,
  onset: {},
  duration: {},
  trend: {},
  context: "",
  medRelationship: "",
  voice: false,
};

export default function CheckInWizard({ symptoms, medication, voice, lang = "en" }: { symptoms: Symptom[]; medication: string | null; voice: boolean; lang?: string }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [note, setNote] = useState("");
  const [ack, setAck] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<"choose" | "voice" | "list">("choose");
  const [voiceNote, setVoiceNote] = useState(false);

  // Draft survives accidental navigation; cleared once the save is accepted.
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null");
      if (d?.picked && typeof d.picked === "object") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only storage
        setDraft({ ...EMPTY, ...d });
        if (Object.keys(d.picked).length || d.none || d.voice) setMode("list");
      }
      if (typeof d?.note === "string") setNote(d.note);
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    sessionStorage.setItem(DRAFT, JSON.stringify({ ...draft, note }));
  }, [ready, draft, note]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const toggle = (code: string) => {
    setAck(false);
    setDraft((d) => {
      const picked = { ...d.picked };
      if (code in picked) delete picked[code];
      else picked[code] = ""; // severity stays patient-unset until they tap one
      return { ...d, picked, none: false, ...(code === "other" ? { otherText: code in picked ? d.otherText : "" } : {}) };
    });
  };
  const toggleNone = () => {
    setAck(false);
    setDraft((d) => ({ ...d, none: !d.none, picked: {}, otherText: "" }));
  };
  const openOther = () => {
    setAck(false);
    setDraft((d) => ({ ...d, picked: { ...d.picked, other: d.picked.other ?? "" }, none: false }));
  };

  const applyVoice = (s: VoiceSuggestion, transcript: string) => {
    setAck(false);
    setNote(transcript);
    setDraft((d) => {
      const picked: Record<string, string> = {};
      const onset = { ...d.onset };
      for (const x of s.symptoms) {
        picked[x.code] = x.severity ?? "";
        if (x.onset) onset[x.code] = x.onset;
      }
      if (s.other) picked.other = "";
      return { ...d, picked, onset, otherText: s.other ?? "", none: false, voice: true };
    });
    setVoiceNote(true);
    setMode("list");
  };

  const labelFor = (code: string) =>
    code === "other" ? draft.otherText.trim() || "Something else" : symptoms.find((s) => s.code === code)?.label ?? code;
  const selected = Object.keys(draft.picked);
  const items = selected.map((code) => ({ code, label: labelFor(code), severity: draft.picked[code] }));
  const otherIncomplete = Boolean(draft.picked.other) && !draft.otherText.trim();
  const severityMissing = selected.some((code) => !draft.picked[code]);
  const step1Ok = (selected.length > 0 && !otherIncomplete && !severityMissing) || draft.none;

  const screening = assessRedFlags({
    codes: selected,
    text: [note, draft.context, draft.otherText].join(" "),
    medication,
  });

  const save = () =>
    start(async () => {
      setError("");
      sessionStorage.removeItem(DRAFT);
      const res = await saveCheckIn({
        items: items.map((i) => ({
          code: i.code,
          label: i.label.slice(0, 80),
          severity: i.severity,
          onset: draft.onset[i.code] || null,
          duration: draft.duration[i.code] || null,
          trend: draft.trend[i.code] || null,
        })),
        noneReported: draft.none,
        note,
        context: draft.context,
        medRelationship: draft.medRelationship || null,
        acknowledged: ack,
        voice: draft.voice,
      });
      if (res?.error) setError(res.error);
    });

  const step = draft.step;
  const back = () => setDraft((d) => ({ ...d, step: d.step === 3 ? 2 : 1 }));

  return (
    <div className="checkin">
      <ol className="ci-steps" aria-label={t(lang, "progress")}>
        {[[t(lang, "stepSymptoms"), 1], [t(lang, "stepDetails"), 2], [t(lang, "stepReview"), 3]].map(([label, n]) => (
          <li key={n} aria-current={step === n ? "step" : undefined}>
            <b>{n}</b> {label}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <>
          {voice && mode === "choose" && (
            <div className="ci-modes">
              <button type="button" className="ci-mode" onClick={() => setMode("voice")}>
                <b>{t(lang, "speak")}</b>
                <span>{t(lang, "speakHint")}</span>
              </button>
              <button type="button" className="ci-mode" onClick={() => setMode("list")}>
                <b>{t(lang, "chooseList")}</b>
                <span>{t(lang, "chooseListHint")}</span>
              </button>
            </div>
          )}
          {voice && mode === "voice" && <VoiceCapture onApply={applyVoice} onCancel={() => setMode("list")} />}
          {voice && mode === "list" && voiceNote && (
            <p className="ci-voice-note" role="status">
              Filled in from what you said. Check each symptom and its severity — nothing is saved yet.{" "}
              <IconButton icon="mic" label="Speak again" onClick={() => setMode("voice")} />
            </p>
          )}
          {(!voice || mode === "list") && (
            <>
          <section className="ci-compose">
            <h2 className="ci-scaffold">Lately I&apos;ve had</h2>
            {selected.length === 0 && !draft.none && <p className="ci-nothing">— nothing to add yet. Pick from the words below.</p>}
            {draft.none && <p className="ci-nothing">You&apos;ve recorded that none of these apply. Add anything else, or continue.</p>}
            {selected.length > 0 && (
              <ul className="ci-list">
                {selected.map((code) => (
                  <li className="ci-line" key={code}>
                    {code === "other" ? (
                      <span className="ci-other-wrap">
                        <input
                          className="input ci-other"
                          aria-label="Name the other symptom"
                          placeholder="In a few words"
                          maxLength={80}
                          value={draft.otherText}
                          onChange={(e) => {
                            setAck(false);
                            set("otherText", e.target.value);
                          }}
                        />
                        <button type="button" className="ci-other-remove" aria-label="Remove this symptom" onClick={() => toggle("other")}>
                          ×
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="ci-line-name"
                        onClick={() => toggle(code)}
                        title={`Remove ${labelFor(code)}`}
                        aria-label={`Remove ${labelFor(code)}`}
                      >
                        {labelFor(code)}
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                    <span className="ci-opts" role="group" aria-label={`${labelFor(code)} severity`}>
                      {SEVERITIES.map((sev) => (
                        <button
                          key={sev}
                          type="button"
                          className="ci-opt"
                          aria-pressed={draft.picked[code] === sev}
                          onClick={() => set("picked", { ...draft.picked, [code]: sev })}
                        >
                          {sev}
                        </button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {severityMissing && <p className="ci-nothing">Choose a severity for each symptom before continuing.</p>}
          </section>

          <section className="ci-also">
            <span className="field-label">{selected.length ? "…and also" : "What’s changed lately?"}</span>
            <div className="ci-words">
              {symptoms
                .filter((s) => !(s.code in draft.picked))
                .map((s) => (
                  <button key={s.code} type="button" className="ci-word" onClick={() => toggle(s.code)}>
                    {s.label}
                  </button>
                ))}
              {!("other" in draft.picked) && (
                <button type="button" className="ci-word" onClick={openOther}>
                  {t(lang, "somethingElse")}
                </button>
              )}
            </div>
            <div className="ci-actions">
              <button type="button" className="ci-opt ci-none" aria-pressed={draft.none} onClick={toggleNone}>
                {t(lang, "noneOfThese")}
              </button>
            </div>
          </section>

          <label className="ci-note" htmlFor="note">
            <span className="field-label">In your own words (optional)</span>
            <textarea
              id="note"
              className="input"
              rows={3}
              maxLength={2000}
              placeholder="e.g. Felt tired by late afternoon."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          <div className="ci-actions">
            <button
              className="btn btn--primary btn--block"
              type="button"
              disabled={!step1Ok || otherIncomplete}
              onClick={() => set("step", 2)}
            >
              {t(lang, "cont")}
            </button>
          </div>
            </>
          )}
        </>
      )}

      {step === 2 && (
        <>
          <section className="ci-compose">
            <h2 className="ci-scaffold">A little more detail</h2>
            <p className="ci-nothing">Answer what you can. Every answer is optional.</p>
            <div className="ci-detail">
              {items.map((i) => (
                <div className="ci-detail-row" key={i.code}>
                  <div className="ci-detail-name">
                    {i.label} <b>· {i.severity}</b>
                  </div>
                  <div className="ci-selects">
                    <label className="field">
                      <span className="field-label">When it started</span>
                      <select className="input" value={draft.onset[i.code] ?? ""} onChange={(e) => set("onset", { ...draft.onset, [i.code]: e.target.value })}>
                        <option value="">Not sure</option>
                        {ONSET.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">How long it lasts</span>
                      <select className="input" value={draft.duration[i.code] ?? ""} onChange={(e) => set("duration", { ...draft.duration, [i.code]: e.target.value })}>
                        <option value="">Not sure</option>
                        {DURATION.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Getting better or worse</span>
                      <select className="input" value={draft.trend[i.code] ?? ""} onChange={(e) => set("trend", { ...draft.trend, [i.code]: e.target.value })}>
                        <option value="">Not sure</option>
                        {TREND.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <label className="ci-note" htmlFor="context">
            <span className="field-label">Anything that seems related? (optional)</span>
            <textarea
              id="context"
              className="input"
              rows={2}
              maxLength={500}
              placeholder="e.g. Started after a stressful week, or after a missed tablet."
              value={draft.context}
              onChange={(e) => set("context", e.target.value)}
            />
          </label>

          <label className="field" htmlFor="med-rel">
            <span className="field-label">Possible relation to your medicine</span>
            <select id="med-rel" className="input" value={draft.medRelationship} onChange={(e) => set("medRelationship", e.target.value)}>
              <option value="">Not sure</option>
              {MED_RELATION.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>

          <div className="ci-actions">
            <button className="btn btn--secondary" type="button" onClick={back}>
              {t(lang, "back")}
            </button>
            <button className="btn btn--primary" type="button" onClick={() => set("step", 3)}>
              {t(lang, "review")}
            </button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <section className="ci-compose">
            <h2 className="ci-scaffold">This is what gets saved</h2>
            {items.length === 0 ? (
              <p className="ci-nothing">No symptoms — you recorded that none of these apply.</p>
            ) : (
              <ul className="ci-review">
                {items.map((i) => (
                  <li key={i.code}>
                    <b>{i.label}</b> · {i.severity}
                    <span>
                      {[draft.onset[i.code], draft.duration[i.code], draft.trend[i.code]].filter(Boolean).join(" · ") || "no timing details"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {draft.context && <p className="ci-quote">Context: {draft.context}</p>}
            {draft.medRelationship && <p className="ci-quote">Medicine: {draft.medRelationship}</p>}
            {note.trim() && <p className="ci-quote">“{note.trim()}”</p>}
          </section>

          {screening.level !== "none" && (
            <section className={`ci-flag ci-flag--${screening.level}`} role={screening.level === "emergency" ? "alert" : "status"}>
              <h2 className="ci-flag-title">{RED_FLAG_LABEL[screening.level]}</h2>
              <p className="ci-flag-what">{screening.matches.map((m) => m.label).join(" · ")}</p>
              <p className="ci-flag-advice">{screening.matches[0]?.advice}</p>
              <p className="tiny">
                Saving only adds this to your journal. It does not contact your clinician or emergency services.
              </p>
              {screening.level === "emergency" && (
                <label className="ci-ack">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  <span>I have read this and I still want to save my check-in.</span>
                </label>
              )}
            </section>
          )}

          {error && (
            <p className="toast toast--error" role="alert">
              {error}
            </p>
          )}

          <div className="ci-actions">
            <button className="btn btn--secondary" type="button" onClick={back}>
              {t(lang, "back")}
            </button>
            <button
              className="btn btn--primary"
              type="button"
              disabled={pending || (screening.level === "emergency" && !ack)}
              onClick={save}
            >
              {pending ? t(lang, "saving") : t(lang, "save")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
