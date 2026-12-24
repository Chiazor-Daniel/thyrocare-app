"use client";

import { useEffect, useRef } from "react";

/** A conversation log that opens on the newest message and scrolls inside the page. */
export default function Thread({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [children]);
  // A reply box that grows takes height from the log; keep the newest message in view.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let height = el.clientHeight;
    const ro = new ResizeObserver(() => {
      if (el.scrollHeight - el.scrollTop - height < 40) el.scrollTop = el.scrollHeight;
      height = el.clientHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="thread" role="log" aria-label={label} ref={ref} tabIndex={0}>
      {children}
    </div>
  );
}
