"use client";

import { useEffect, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveCheckIn } from "@/app/actions";
import { SEVERITIES } from "@/lib/symptoms";
import { t } from "@/lib/i18n";
import Icon from "@/components/Icon";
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
  const [mode, setMode] = useState<"choose" | "voice" | "heard" | "list">(voice ? "choose" : "list");

  // Draft survives accidental navigation; cleared once the save is accepted.
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null");
      if (d?.picked && typeof d.picked === "object") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only storage
        setDraft({ ...EMPTY, ...d });
        if (d.voice && d.step === 1) setMode("heard");
        else if (Object.keys(d.picked).length || d.none) setMode("list");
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
      const onset: Record<string, string> = {};
      for (const x of s.symptoms) {
        picked[x.code] = x.severity ?? "";
        if (x.onset) onset[x.code] = x.onset;
      }
      if (s.other) picked.other = "";
      return { ...d, picked, onset, otherText: s.other ?? "", none: false, voice: true, step: 1 };
    });
    setMode("heard");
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

  const step = draft.step;
  const save = () =>
    start(async () => {
      setError("");
      sessionStorage.removeItem(DRAFT);
      const keep = (message: string) => {
        sessionStorage.setItem(DRAFT, JSON.stringify({ ...draft, note }));
        setError(message);
      };
      try {
      const res = await saveCheckIn({
        items: items.map((i) => ({
          code: i.code,
          label: i.label.slice(0, 80),
          severity: i.severity,
          onset: draft.onset[i.code] || null,
          duration: draft.duration[i.code] || null,
          trend: draft.trend[i.code] || null,
        })),
        noneReported: draft.none || items.length === 0,
        note,
        context: draft.context,
        medRelationship: draft.medRelationship || null,
        acknowledged: ack,
        voice: draft.voice,
      });
      if (res?.error) keep(res.error);
      } catch (e) {
        unstable_rethrow(e); // a successful save ends in a redirect, which travels as an exception
        keep("That did not save. Check your connection and try again; your answers are still here.");
      }
    });

  const back = () => setDraft((d) => ({ ...d, step: d.step === 3 ? 2 : 1 }));

  // Warning signs interrupt the moment they are reported, not after the optional questions.
  const flagCard = screening.level === "none" ? null : (
    <section className={`ci-flag ci-flag--${screening.level}`} role={screening.level === "emergency" ? "alert" : "status"}>
              <h2 className="ci-flag-title">{RED_FLAG_LABEL[screening.level]}</h2>
              <p className="ci-flag-what">{screening.matches.map((m) => m.label).join(" · ")}</p>
              <p className="ci-flag-advice">{screening.matches[0]?.advice}</p>
              {screening.level === "emergency" && <a className="btn btn--primary" href="tel:112">Call 112</a>}
              <p className="tiny">ThyroCare does not contact anyone for you.</p>
              {screening.level === "emergency" && (step === 3 || mode === "heard") && (
                <label className="ci-ack">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  <span>I have read this and I still want to save my check-in.</span>
                </label>
              )}
            </section>
  );

  return (
    <div className="checkin">
      {mode === "list" && <ol className="ci-steps" aria-label={t(lang, "progress")}>
        {[[t(lang, "stepSymptoms"), 1], [t(lang, "stepDetails"), 2], [t(lang, "stepReview"), 3]].map(([label, n]) => (
          <li key={n} aria-current={step === n ? "step" : undefined}>
            <b>{n}</b> {label}
          </li>
        ))}
      </ol>}

      {step === 1 && (
        <>
          {voice && mode === "choose" && (
            <div className="ci-modes">
              <button type="button" className="ci-mode" onClick={() => setMode("voice")}>
                <Icon name="mic" size={26} />
                <b>{t(lang, "speak")}</b>
                <span>{t(lang, "speakHint")}</span>
              </button>
              <button type="button" className="ci-mode" onClick={() => setMode("list")}>
                <Icon name="checkAll" size={26} />
                <b>{t(lang, "chooseList")}</b>
                <span>{t(lang, "chooseListHint")}</span>
              </button>
            </div>
          )}
          {voice && mode === "voice" && <VoiceCapture onApply={applyVoice} onCancel={() => setMode("list")} />}
          {mode === "heard" && (
            <section className="heard" aria-labelledby="heard-title">
              <h2 id="heard-title" className="ci-scaffold">{items.length ? "Here is what I heard" : "No symptoms today?"}</h2>
              <textarea className="heard-words" aria-label="What you said. You can correct it." value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
              {flagCard}
              {items.length > 0 && (
                <ul className="heard-list">
                  {items.map((i) => (
                    <li key={i.code}>
                      <div className="heard-name">
                        <b>{i.label}</b>
                        {draft.onset[i.code] && <span>since {draft.onset[i.code]!.toLowerCase()}</span>}
                        <button type="button" className="link" onClick={() => toggle(i.code)} aria-label={`Remove ${i.label}`}>Remove</button>
                      </div>
                      <div className="chips" role="group" aria-label={`How strong is ${i.label}?`}>
                        {SEVERITIES.map((sev) => (
                          <button key={sev} type="button" className="chip-btn" aria-pressed={i.severity === sev} onClick={() => set("picked", { ...draft.picked, [i.code]: sev })}>{sev}</button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {error && <p className="toast toast--error" role="alert">{error}</p>}
              <div className="heard-save">
                <button className="btn btn--primary btn--block" type="button" disabled={pending || severityMissing || (screening.level === "emergency" && !ack)} onClick={save}>
                  {pending ? t(lang, "saving") : items.length === 0 ? "Save as no symptoms" : severityMissing ? "Choose how strong it is" : t(lang, "save")}
                </button>
                <div className="heard-more">
                  <button type="button" className="btn btn--ghost" onClick={() => setMode("voice")}>Speak again</button>
                  <button type="button" className="btn btn--ghost" onClick={() => setMode("list")}>Add from the list</button>
                </div>
              </div>
            </section>
          )}
          {mode === "list" && (
            <>
          <section className="ci-compose">
            <h2 className="ci-scaffold">Lately I&apos;ve had</h2>
            {selected.length === 0 && !draft.none && <p className="ci-nothing">Tap what applies.</p>}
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

          {flagCard}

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
            <p className="ci-nothing">{items.length ? "Skip anything you are not sure about." : "Anything you want to add?"}</p>
            {items.map((i) => (
              <div className="ask-group" key={i.code}>
                <h3>{i.label} <span>{i.severity.toLowerCase()}</span></h3>
                <Choice label="Since" options={ONSET} value={draft.onset[i.code] ?? ""} onPick={(v) => set("onset", { ...draft.onset, [i.code]: v })} />
                <Choice label="Lasting" options={DURATION} value={draft.duration[i.code] ?? ""} onPick={(v) => set("duration", { ...draft.duration, [i.code]: v })} />
                <Choice label="Compared with before" options={TREND} value={draft.trend[i.code] ?? ""} onPick={(v) => set("trend", { ...draft.trend, [i.code]: v })} />
              </div>
            ))}
          </section>

          {items.length > 0 && medication && (
            <Choice label={`Does it seem linked to your ${medication}?`} options={MED_RELATION} value={draft.medRelationship} onPick={(v) => set("medRelationship", v)} />
          )}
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
          <label className="ci-note" htmlFor="context">
            <span className="field-label">Sleep, stress, travel, a missed tablet? <span className="muted">(optional)</span></span>
            <textarea id="context" className="input" rows={2} maxLength={500} value={draft.context} onChange={(e) => set("context", e.target.value)} />
          </label>

          {flagCard}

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
              <p className="ci-nothing">No symptoms today.</p>
            ) : (
              <ul className="ci-review">
                {items.map((i) => (
                  <li key={i.code}>
                    <b>{i.label}</b> {i.severity.toLowerCase()}
                    {[draft.onset[i.code], draft.duration[i.code], draft.trend[i.code]].some(Boolean) && (
                      <span>{[draft.onset[i.code] && `Since ${draft.onset[i.code]!.toLowerCase()}`, draft.duration[i.code] && `lasting ${draft.duration[i.code]!.toLowerCase()}`, draft.trend[i.code]?.toLowerCase()].filter(Boolean).join(", ")}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {draft.context && <p className="ci-quote">{draft.context}</p>}
            {draft.medRelationship && <p className="ci-quote">Linked to your medicine: {draft.medRelationship.toLowerCase()}</p>}
            {note.trim() && <p className="ci-quote">“{note.trim()}”</p>}
          </section>

          {flagCard}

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

/** One optional question as tap-once answers; tapping the chosen one again clears it. */
function Choice({ label, options, value, onPick }: { label: string; options: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="ask" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="chips">
        {options.map((o) => (
          <button key={o} type="button" className="chip-btn" aria-pressed={value === o} onClick={() => onPick(value === o ? "" : o)}>{o}</button>
        ))}
      </div>
    </div>
  );
}
