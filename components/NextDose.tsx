"use client";

import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/schedule";

/**
 * In-app only: there is no push, cron or background job, so this ticks while
 * the page is open and stops when it closes.
 */
export default function NextDose({
  target,
  hhmm,
  tomorrow,
  quiet,
  initialMinutes,
}: {
  target: string;
  hhmm: string;
  tomorrow: boolean;
  quiet: boolean;
  initialMinutes: number;
}) {
  const [minutes, setMinutes] = useState(initialMinutes);

  useEffect(() => {
    const tick = () => setMinutes(Math.max(0, Math.round((new Date(target).getTime() - Date.now()) / 60_000)));
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [target]);

  return (
    <span className="next-dose">
      <span className="next-dose-count" suppressHydrationWarning>
        {formatCountdown(minutes)}
      </span>
      <span className="next-dose-when">
        · {hhmm}
        {tomorrow ? " tomorrow" : ""}
        {quiet ? " · quiet hours" : ""}
      </span>
    </span>
  );
}
