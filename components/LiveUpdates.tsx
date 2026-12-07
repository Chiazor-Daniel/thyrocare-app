"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const TYPES = ["checkin", "dose", "lab", "access", "sensor"] as const;

/**
 * Opens the per-user SSE stream and refreshes the server-rendered page when
 * something changes. If the stream cannot stay up, it falls back to polling so
 * the screen still converges. `patientId` adds the clinician access check.
 */
export default function LiveUpdates({ patientId, inline = false }: { patientId?: number; inline?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<"live" | "retrying">("retrying");
  const allowed = useRef<boolean | null>(null);

  useEffect(() => {
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let fallback: ReturnType<typeof setInterval> | undefined;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let probe: ReturnType<typeof setTimeout> | undefined;
    let sawFrame = false;
    let attempt = 0;
    let stopped = false;

    const refresh = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => router.refresh(), 350);
    };

    const checkAccess = async () => {
      if (patientId === undefined) return refresh();
      try {
        const res = await fetch(`/api/clinician/access?patientId=${patientId}`, { cache: "no-store" });
        const data = (await res.json()) as { allowed?: boolean };
        if (stopped || typeof data.allowed !== "boolean") return;
        if (allowed.current === null) allowed.current = data.allowed;
        else if (data.allowed !== allowed.current) {
          allowed.current = data.allowed;
          refresh();
        }
      } catch {
        // next tick
      }
    };

    const stopFallback = () => {
      if (fallback) clearInterval(fallback);
      fallback = undefined;
    };

    const startFallback = () => {
      if (fallback) return;
      fallback = setInterval(checkAccess, patientId === undefined ? 12_000 : 5_000);
      void checkAccess();
    };

    const connect = () => {
      if (stopped) return;
      source = new EventSource("/api/events");
      source.onopen = () => {
        attempt = 0;
        setState("live");
        // Headers can arrive while a buffering proxy holds every frame; poll if
        // the stream's own `ready` event never lands.
        probe = setTimeout(() => {
          if (!sawFrame) startFallback();
        }, 8_000);
      };
      source.onerror = () => {
        source?.close();
        source = undefined;
        if (stopped) return;
        setState("retrying");
        startFallback();
        const delay = Math.min(30_000, 3_000 * 2 ** attempt++);
        retry = setTimeout(connect, delay);
      };
      const onFrame = () => {
        sawFrame = true;
        if (probe) clearTimeout(probe);
        stopFallback();
        refresh();
      };
      source.addEventListener("ready", onFrame);
      for (const type of TYPES) source.addEventListener(type, onFrame);
    };

    connect();
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkAccess();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      source?.close();
      if (retry) clearTimeout(retry);
      if (probe) clearTimeout(probe);
      clearTimeout(debounceTimer);
      stopFallback();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [patientId, router]);

  return (
    <span className={`live-pill live-pill--${state}${inline ? " live-pill--inline" : ""}`} role="status" aria-live="polite" title="Updates arrive automatically">
      <span className="live-dot" aria-hidden="true" />
      {state === "live" ? "Live" : "Reconnecting"}
    </span>
  );
}
