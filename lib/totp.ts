import { TOTP, Secret } from "otpauth";

/** 30-second, 6-digit TOTP with one step of clock drift either side. */
export function verifyTotp(code: string, secret: string): boolean {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  return (
    new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).validate({ token: clean, window: 1 }) !== null
  );
}

export function totpUri(secret: string, account: string): string {
  return new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30, issuer: "ThyroCare", label: account }).toString();
}
