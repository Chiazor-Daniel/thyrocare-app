export const TIMEZONES = [
  ["Africa/Lagos", "Lagos (WAT)"],
  ["Africa/Accra", "Accra (GMT)"],
  ["Africa/Nairobi", "Nairobi (EAT)"],
  ["Africa/Johannesburg", "Johannesburg (SAST)"],
  ["Africa/Cairo", "Cairo (EET)"],
  ["Europe/London", "London"],
  ["Europe/Paris", "Paris / Berlin (CET)"],
  ["Asia/Dubai", "Dubai (GST)"],
  ["Asia/Kolkata", "India (IST)"],
  ["America/New_York", "New York (ET)"],
  ["America/Chicago", "Chicago (CT)"],
  ["America/Los_Angeles", "Los Angeles (PT)"],
] as const;

export const TIMEZONE_IDS = TIMEZONES.map(([id]) => id) as [string, ...string[]];
