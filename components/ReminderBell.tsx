"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Icon, { type IconName } from "@/components/Icon";

type State = "none" | "snoozed" | "dismissed";

/** The dose reminder lives on the dose card as a bell. Its state is the icon; the menu changes it. */
export default function ReminderBell({
  eventId,
  state,
  until,
  time,
  due,
  action,
}: {
  eventId: number;
  state: State;
  until: string | null;
  /** Today's dose time, and whether it has passed. */
  time: string;
  due: boolean;
  action: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [canAsk, setCanAsk] = useState(false);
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

  const show = state === "snoozed" ? until : state === "dismissed" ? "Off" : due ? "Remind me" : time;
  const label = state === "dismissed" ? "Reminder is off for today" : state === "none" && due ? "Remind me later" : `Reminder at ${show}`;
  const later = { icon: "clock", text: "Remind me in 30 min", mode: "snooze" } as const;
  const off = { icon: "bellOff", text: "Turn off for today", mode: "dismiss" } as const;
  const items: { icon: IconName; text: string; mode: "snooze" | "dismiss" | "clear" }[] =
    state === "dismissed"
      ? [{ icon: "bell", text: "Turn the reminder back on", mode: "clear" }]
      : state === "snoozed"
        ? [{ icon: "bell", text: "Cancel this reminder", mode: "clear" }, off]
        : due
          ? [later, off]
          : [off];

  return (
    <div className="reminder" ref={wrap}>
      <button
        type="button"
        className={`icon-btn icon-btn--pill${state === "snoozed" ? " icon-btn--accent" : ""}`}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setCanAsk("Notification" in window && Notification.permission === "default");
          setOpen((o) => !o);
        }}
      >
        <Icon name={state === "dismissed" ? "bellOff" : "bell"} />
        <span className="icon-btn-time" aria-hidden="true">{show}</span>
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((i) => (
            <button key={i.mode} type="button" role="menuitem" className="menu-item" disabled={pending} onClick={() => run(i.mode)}>
              <Icon name={i.icon} size={18} />
              {i.text}
            </button>
          ))}
          {canAsk && (
            <button type="button" role="menuitem" className="menu-item" onClick={() => void Notification.requestPermission().then(() => setCanAsk(false))}>
              <Icon name="bell" size={18} />
              Notify me on this device
            </button>
          )}
          <p className="tiny muted menu-note">Rings while ThyroCare is open. A dose you do not answer is never recorded as missed.</p>
        </div>
      )}
    </div>
  );
}
