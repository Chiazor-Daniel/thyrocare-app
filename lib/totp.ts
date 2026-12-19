import { TOTP, Secret } from "otpauth";

function totp(secret: string) {
  return new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 });
}

/**
 * The 30-second step a code belongs to (one step of clock drift either side), or null.
 * Callers store the step and refuse anything not newer, so a code cannot be replayed.
 */
export function verifyTotpStep(code: string, secret: string): number | null {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const delta = totp(secret).validate({ token: clean, window: 1 });
  return delta === null ? null : Math.floor(Date.now() / 30_000) + delta;
}

export function verifyTotp(code: string, secret: string): boolean {
  return verifyTotpStep(code, secret) !== null;
}

export function totpUri(secret: string, account: string): string {
  return new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30, issuer: "ThyroCare", label: account }).toString();
}
