"use client";

import { useEffect, useRef, useState } from "react";

/** Real pixel width of a chart's box, so its text stays readable on a phone instead of shrinking with the drawing. */
export function useWidth<T extends HTMLElement>(initial = 640, min = 260) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e?.contentRect.width ?? 0);
      if (w > 0) setWidth(Math.max(min, w)); // a hidden tab measures 0
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, width] as const;
}
