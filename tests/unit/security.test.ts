import { describe, expect, it } from "vitest";
import { Secret, TOTP } from "otpauth";
import { sniffLabFile } from "@/lib/upload-sniff";
import { verifyTotpStep } from "@/lib/totp";

describe("upload sniffing", () => {
  it("accepts PNG, JPEG and PDF by their own bytes", () => {
    expect(sniffLabFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffLabFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe("image/jpeg");
    expect(sniffLabFile(Buffer.from("%PDF-1.7\n"))).toBe("application/pdf");
  });

  it("rejects HTML, scripts and empty files whatever the browser called them", () => {
    expect(sniffLabFile(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffLabFile(Buffer.from("MZ\u0090\u0000"))).toBeNull();
    expect(sniffLabFile(Buffer.alloc(0))).toBeNull();
  });
});

describe("TOTP step (replay protection)", () => {
  const secret = new Secret({ size: 20 }).base32;
  const code = (offsetSteps = 0) =>
    new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate({ timestamp: Date.now() + offsetSteps * 30_000 });

  it("returns the step a code belongs to, so the caller can refuse a second use", () => {
    const now = Math.floor(Date.now() / 30_000);
    expect(verifyTotpStep(code(0), secret)).toBe(now);
    expect(verifyTotpStep(code(-1), secret)).toBe(now - 1);
  });

  it("rejects wrong, malformed and far-off codes", () => {
    expect(verifyTotpStep("000000", secret)).toBeNull();
    expect(verifyTotpStep("12345", secret)).toBeNull();
    expect(verifyTotpStep("abcdef", secret)).toBeNull();
    expect(verifyTotpStep(code(5), secret)).toBeNull();
  });
});
