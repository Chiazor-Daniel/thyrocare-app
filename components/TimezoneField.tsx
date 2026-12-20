"use client";

import { useState, useSyncExternalStore } from "react";
import IconButton from "@/components/IconButton";
import { TIMEZONES } from "@/lib/timezones";

const noop = () => () => {};
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "";

function friendlyZone(tz: string) {
  const city = (tz.split("/").pop() ?? tz).replace(/_/g, " ");
  try {
    const short = new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    return short ? `${city} (${short})` : city;
  } catch {
    return city;
  }
}

/** The time zone is read from the device; the person only sees a "Change" button. */
export default function TimezoneField({ defaultValue, detect = false, id = "timezone" }: { defaultValue: string; detect?: boolean; id?: string }) {
  const found = useSyncExternalStore(noop, deviceZone, () => "");
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const auto = detect && found !== "" && picked === null;
  const tz = picked ?? (detect && found ? found : defaultValue);
  const known = TIMEZONES.some(([v]) => v === tz);
  const label = TIMEZONES.find(([v]) => v === tz)?.[1] ?? friendlyZone(tz);

  if (editing)
    return (
      <select id={id} className="input" name="timezone" value={tz} onChange={(e) => setPicked(e.target.value)}>
        {!known && <option value={tz}>{label}</option>}
        {TIMEZONES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    );

  return (
    <div className="tz-auto">
      <input type="hidden" name="timezone" value={tz} />
      <span id={id}>
        {label}
        {auto ? " · detected from your device" : ""}
      </span>
      <IconButton icon="pencil" label="Change time zone" onClick={() => setEditing(true)} />
    </div>
  );
}
