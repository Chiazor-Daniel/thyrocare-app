"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Icon, { type IconName } from "@/components/Icon";

type State = "none" | "snoozed" | "dismissed";

/** The dose reminder lives on the dose card as a bell. Its state is the icon; the menu changes it. */
export default function ReminderBell({
  eventId,
  state,
  until,
  action,
}: {
  eventId: number;
  state: State;
  until: string | null;
  action: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const run = (mode: "snooze" | "dismiss" | "clear") =>
    start(async () => {
      const fd = new FormData();
      fd.set("eventId", String(eventId));
      fd.set("mode", mode);
      await action(fd);
      setOpen(false);
    });

  const label = state === "snoozed" ? `Reminder at ${until}` : state === "dismissed" ? "Reminder off for today" : "Reminder options";
  const items: { icon: IconName; text: string; mode: "snooze" | "dismiss" | "clear" }[] =
    state === "none"
      ? [
          { icon: "clock", text: "Remind me in 30 min", mode: "snooze" },
          { icon: "bellOff", text: "Turn off for today", mode: "dismiss" },
        ]
      : state === "snoozed"
        ? [
            { icon: "bell", text: "Cancel the reminder", mode: "clear" },
            { icon: "bellOff", text: "Turn off for today", mode: "dismiss" },
          ]
        : [{ icon: "bell", text: "Turn the reminder back on", mode: "clear" }];

  return (
    <div className="reminder" ref={wrap}>
      <button
        type="button"
        className={`icon-btn${state === "snoozed" ? " icon-btn--accent icon-btn--pill" : ""}`}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name={state === "dismissed" ? "bellOff" : "bell"} />
        {state === "snoozed" && <span className="icon-btn-time" aria-hidden="true">{until}</span>}
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((i) => (
            <button key={i.mode} type="button" role="menuitem" className="menu-item" disabled={pending} onClick={() => run(i.mode)}>
              <Icon name={i.icon} size={18} />
              {i.text}
            </button>
          ))}
          <p className="tiny muted menu-note">Not answering is never recorded as a missed dose.</p>
        </div>
      )}
    </div>
  );
}
