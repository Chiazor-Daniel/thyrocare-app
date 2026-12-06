import { TOTP, Secret } from "otpauth";
import { describe, expect, it } from "vitest";
import { totpUri, verifyTotp } from "@/lib/totp";

const SECRET = "JBSWY3DPEHPK3PXP";

describe("TOTP", () => {
  it("accepts the current code and formats spaces away", () => {
    const code = new TOTP({ secret: Secret.fromBase32(SECRET), digits: 6, period: 30 }).generate();
    expect(verifyTotp(code, SECRET)).toBe(true);
    expect(verifyTotp(`${code.slice(0, 3)} ${code.slice(3)}`, SECRET)).toBe(true);
  });

  it("rejects wrong shapes, wrong codes and wrong secrets", () => {
    expect(verifyTotp("12345", SECRET)).toBe(false);
    expect(verifyTotp("abcdef", SECRET)).toBe(false);
    expect(verifyTotp("000000", SECRET)).toBe(false);
    expect(verifyTotp("123456", "GEZDGNBVGY3TQOJQ")).toBe(false);
  });

  it("builds a scannable otpauth URI", () => {
    const uri = totpUri(SECRET, "amara@demo.local");
    expect(uri.startsWith("otpauth://totp/ThyroCare:amara%40demo.local")).toBe(true);
    expect(uri).toContain("issuer=ThyroCare");
    expect(uri).toContain("secret=" + SECRET);
  });
});
