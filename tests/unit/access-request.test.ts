import { describe, expect, it } from "vitest";
import { accessRequestSchema } from "@/lib/validation";

describe("clinic access request form", () => {
  const ok = { name: "Dr Ngozi Bello", email: " Ngozi@ABU.example ", organisation: "ABU Teaching Hospital" };

  it("accepts a minimal request and normalises the email", () => {
    const r = accessRequestSchema.parse(ok);
    expect(r.email).toBe("ngozi@abu.example");
    expect(r.roleTitle).toBe("");
    expect(r.message).toBe("");
  });

  it("rejects missing clinic, bad email and oversized messages", () => {
    expect(accessRequestSchema.safeParse({ ...ok, organisation: "" }).success).toBe(false);
    expect(accessRequestSchema.safeParse({ ...ok, email: "not-an-email" }).success).toBe(false);
    expect(accessRequestSchema.safeParse({ ...ok, message: "x".repeat(1001) }).success).toBe(false);
  });
});
