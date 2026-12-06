"use client";

import { useEffect, useRef, useState } from "react";

/** Approved two-video alpha toggle. Forward-only clips: in.webm = focus→rest, out.webm = rest→focus. */
export default function ThyroidBust({ waiting = false, bloom = false }: { waiting?: boolean; bloom?: boolean }) {
  const restV = useRef<HTMLVideoElement>(null);
  const focusV = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLElement>(null);
  const toggleRef = useRef<() => void>(() => {});
  const state = useRef({ rate: 2.5, focused: false, busy: false });
  const [focused, setFocusedState] = useState(false);

  useEffect(() => {
    const o = restV.current!;
    const i = focusV.current!;
    const s = state.current;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

    const show = (el: HTMLVideoElement) => {
      i.classList.toggle("active", el === i);
      o.classList.toggle("active", el === o);
    };
    const setFocused = (f: boolean) => {
      s.focused = f;
      setFocusedState(f);
      stage.current?.closest(".screen")?.classList.toggle("focused", f);
      sessionStorage.setItem("thyroid.focus", f ? "1" : "0");
    };
    const rateLabel = () => {
      const el = document.getElementById("rate");
      if (el) el.textContent = s.rate.toFixed(2).replace(/0$/, "") + "×";
    };
    const apply = () => {
      i.playbackRate = s.rate;
      o.playbackRate = s.rate;
    };

    const toRest = () => {
      const d = isFinite(o.duration) ? o.duration : 4;
      o.currentTime = Math.max(0, d - 0.05);
      show(o);
    };
    const toFocus = () => {
      const d = isFinite(i.duration) ? i.duration : 4;
      i.currentTime = Math.max(0, d - 0.05);
      show(i);
    };

    const restore = () => {
      if (sessionStorage.getItem("thyroid.focus") === "1") {
        setFocused(true);
        toFocus();
      } else if (reduce) toRest();
      else {
        // Intro: play the focus→rest clip from its first frame so the page opens
        // zoomed in and settles into the rest pose.
        show(o);
        o.currentTime = 0;
        o.playbackRate = s.rate;
        o.play();
      }
    };
    if (o.readyState >= 1) restore();
    else o.addEventListener("loadedmetadata", restore, { once: true });

    o.addEventListener("ended", () => {
      s.busy = false;
      setFocused(false);
    });
    i.addEventListener("ended", () => {
      s.busy = false;
      setFocused(true);
    });

    const toggle = () => {
      if (s.busy) return;
      if (reduce) {
        if (s.focused) toRest();
        else toFocus();
        setFocused(!s.focused);
        return;
      }
      s.busy = true;
      if (s.focused) {
        show(o);
        o.currentTime = 0;
        apply();
        o.play();
      } else {
        show(i);
        i.currentTime = 0;
        apply();
        i.play();
      }
      setFocused(!s.focused);
    };
    toggleRef.current = toggle;

    const onClick = () => toggle();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
      if (e.key === "Escape" && s.focused) toggle();
    };
    const onGlobal = (e: KeyboardEvent) => {
      if (e.key === "]") s.rate = Math.min(4, +(s.rate + 0.25).toFixed(2));
      if (e.key === "[") s.rate = Math.max(1, +(s.rate - 0.25).toFixed(2));
      rateLabel();
      apply();
    };
    const el = stage.current!;
    el.addEventListener("click", onClick);
    el.addEventListener("keydown", onKey);
    addEventListener("keydown", onGlobal);
    rateLabel();
    return () => {
      el.removeEventListener("click", onClick);
      el.removeEventListener("keydown", onKey);
      removeEventListener("keydown", onGlobal);
    };
  }, []);

  return (
    <>
      <section
        className={`hero${waiting ? " hero--waiting" : ""}${bloom ? " hero--bloom" : ""}`}
        ref={stage}
        role="button"
        tabIndex={0}
        aria-label="Toggle thyroid focus"
        aria-pressed={focused}
      >
        <video ref={restV} src="/thyroid/in.webm?v=9" muted playsInline preload="auto" aria-hidden="true" />
        <video ref={focusV} src="/thyroid/out.webm?v=9" muted playsInline preload="auto" aria-hidden="true" />
        <div className="callout">
          <i />
          Thyroid gland
        </div>
      </section>
      {focused && (
        <button className="stage-back" type="button" onClick={() => toggleRef.current()}>
          <span aria-hidden="true">←</span> Back to overview
        </button>
      )}
    </>
  );
}
