"use client";

import { useEffect, useRef, useState } from "react";
import { suggestFromVoice } from "@/app/ai-actions";
import type { VoiceSuggestion } from "@/lib/voice";

type Phase = "idle" | "listening" | "processing";

const MAX_SECONDS = 60;
const POLL_MS = 2500;
const BARS = 28;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * One guided step: tap, speak (live words and a level meter), a short "reading" stage, then hand
 * the suggestions to the check-in. Nothing is saved here.
 */
export default function VoiceCapture({
  onApply,
  onCancel,
}: {
  onApply: (s: VoiceSuggestion, transcript: string) => void;
  onCancel: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [text, setText] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [stage, setStage] = useState<"heard" | "reading">("heard");
  const [error, setError] = useState("");

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const seq = useRef(0);
  const inflight = useRef(false);
  const stopAll = useRef<() => void>(() => {});
  const bars = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => () => stopAll.current(), []);

  const transcribeSoFar = async (final: boolean) => {
    if (!chunks.current.length || (inflight.current && !final)) return;
    const blob = new Blob(chunks.current, { type: recorder.current?.mimeType || "audio/webm" });
    const mine = ++seq.current;
    inflight.current = true;
    try {
      const res = await fetch("/api/transcribe", { method: "POST", headers: { "content-type": blob.type }, body: blob });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok || !data.text) {
        if (final) throw new Error(data.error ?? "We could not hear that clearly. Try again, or choose from the list.");
        return;
      }
      if (final || mine === seq.current) setText(data.text);
      return data.text;
    } finally {
      inflight.current = false;
    }
  };

  const finish = async () => {
    setPhase("processing");
    setStage("heard");
    try {
      const heard = await transcribeSoFar(true);
      if (!heard) throw new Error("We could not hear that clearly. Try again, or choose from the list.");
      setStage("reading");
      const res = await suggestFromVoice(heard);
      if (!res.suggestion) throw new Error(res.error ?? "Could not read that. Try again.");
      onApply(res.suggestion, heard);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again, or choose from the list.");
      setPhase("idle");
    }
  };

  const begin = async () => {
    setError("");
    setText("");
    setSeconds(0);
    chunks.current = [];
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record. Choose from the list instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      recorder.current = mr;
      mr.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);

      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const freq = new Uint8Array(analyser.frequencyBinCount);
      let raf = 0;
      const draw = () => {
        analyser.getByteFrequencyData(freq);
        bars.current.forEach((el, i) => {
          if (el) el.style.transform = `scaleY(${Math.max(0.12, (freq[Math.min(i + 2, freq.length - 1)] ?? 0) / 255)})`;
        });
        raf = requestAnimationFrame(draw);
      };
      draw();

      const clockTimer = setInterval(() => setSeconds((s) => s + 1), 1000);
      const poll = setInterval(() => void transcribeSoFar(false).catch(() => {}), POLL_MS);
      const limit = setTimeout(() => mr.state === "recording" && mr.stop(), MAX_SECONDS * 1000);
      stopAll.current = () => {
        cancelAnimationFrame(raf);
        clearInterval(clockTimer);
        clearInterval(poll);
        clearTimeout(limit);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => {});
        if (mr.state === "recording") mr.stop();
      };
      mr.onstop = () => {
        stopAll.current = () => {};
        cancelAnimationFrame(raf);
        clearInterval(clockTimer);
        clearInterval(poll);
        clearTimeout(limit);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => {});
        void finish();
      };
      mr.start(500);
      setPhase("listening");
    } catch {
      setError("Microphone access was blocked. Allow it in your browser, or choose from the list.");
    }
  };

  const cancel = () => {
    const mr = recorder.current;
    if (mr) mr.onstop = null;
    stopAll.current();
    stopAll.current = () => {};
    setPhase("idle");
    setText("");
  };

  // Choosing "Speak" is the start: no second tap. The timer keeps a double mount from opening two microphones.
  const beginRef = useRef(begin);
  useEffect(() => {
    const id = setTimeout(() => void beginRef.current(), 0);
    return () => clearTimeout(id);
  }, []);

  return (
    <section className="vc" aria-label="Speak your check-in">
      {phase === "idle" && (
        <div className="vc-body">
          <button type="button" className="vc-mic" onClick={begin} aria-label="Start speaking">
            <MicIcon />
          </button>
          <h2 className="vc-title">{error ? "Tap to try again" : "Allow the microphone to start"}</h2>
          <p className="small muted">For example: “I’ve been very tired and cold since Monday.”</p>
          <button type="button" className="link" onClick={onCancel}>
            Choose from a list instead
          </button>
        </div>
      )}

      {phase === "listening" && (
        <div className="vc-body">
          <div className="vc-mic vc-mic--live" aria-hidden="true">
            <MicIcon />
          </div>
          <h2 className="vc-title" role="status">
            Listening… <span className="vc-clock">{clock(seconds)}</span>
          </h2>
          <div className="vc-bars" aria-hidden="true">
            {Array.from({ length: BARS }, (_, i) => (
              <span key={i} ref={(el) => { bars.current[i] = el; }} />
            ))}
          </div>
          <p className="vc-live" aria-live="polite">
            {text || <span className="muted">Your words will appear here as you speak.</span>}
            <span className="vc-caret" aria-hidden="true" />
          </p>
          <div className="stack stack--row">
            <button type="button" className="btn btn--primary" onClick={() => recorder.current?.stop()}>
              Done
            </button>
            <button type="button" className="btn btn--ghost" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {phase === "processing" && (
        <div className="vc-body" aria-live="polite">
          <div className="vc-spinner" aria-hidden="true" />
          <h2 className="vc-title">Getting your check-in ready…</h2>
          <ol className="vc-steps">
            <li data-done="true">Heard you</li>
            <li data-done={stage === "reading" ? "false" : undefined} data-active={stage === "reading" ? "true" : undefined}>
              {stage === "reading" ? "Finding the symptoms you mentioned…" : "Writing it down…"}
            </li>
          </ol>
          {text && <p className="vc-live vc-live--quiet">“{text}”</p>}
        </div>
      )}

      {error && (
        <p className="small" role="alert" style={{ color: "var(--danger, #f97066)", marginTop: 10 }}>
          {error}
        </p>
      )}
    </section>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}
