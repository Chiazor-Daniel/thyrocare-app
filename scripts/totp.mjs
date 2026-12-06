#!/usr/bin/env node
// Prints a current 6-digit code for the demo clinician's TOTP secret.
// Usage: npm run demo:totp -- <base32-secret>   (or set DEMO_MFA_SECRET)
import { TOTP, Secret } from "otpauth";

const secret = process.argv[2] ?? process.env.DEMO_MFA_SECRET;
if (!secret) {
  console.error("Pass a base32 secret or set DEMO_MFA_SECRET.");
  process.exit(1);
}

try {
  const totp = new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 });
  console.log(totp.generate());
} catch {
  console.error("Not a valid base32 TOTP secret.");
  process.exit(1);
}
