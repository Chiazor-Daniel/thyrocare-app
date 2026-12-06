import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptBytes, encryptBytes, isEncrypted } from "@/lib/crypto";

const key = Buffer.alloc(32, 9);
const plain = Buffer.from("synthetic lab panel bytes");

describe("lab-file encryption", () => {
  it("marks ciphertext and round-trips the plaintext", () => {
    const { bytes, ivHex } = encryptBytes(plain, key);
    expect(isEncrypted(bytes)).toBe(true);
    expect(bytes.subarray(0, 6).toString("ascii")).toBe("TCENC1");
    expect(bytes.includes(plain)).toBe(false);
    expect(ivHex).toHaveLength(24);
    expect(decryptBytes(bytes, key).equals(plain)).toBe(true);
  });

  it("uses a fresh IV per call", () => {
    expect(encryptBytes(plain, key).ivHex).not.toBe(encryptBytes(plain, key).ivHex);
  });

  it("passes legacy plaintext files through unchanged", () => {
    expect(isEncrypted(plain)).toBe(false);
    expect(decryptBytes(plain, key).equals(plain)).toBe(true);
  });

  it("fails closed on a wrong key or a flipped tag byte", () => {
    const { bytes } = encryptBytes(plain, key);
    expect(() => decryptBytes(bytes, crypto.randomBytes(32))).toThrow();
    const tampered = Buffer.from(bytes);
    tampered[20] ^= 0x01;
    expect(() => decryptBytes(tampered, key)).toThrow();
  });
});
