import crypto from "node:crypto";
import { env } from "./env";

/**
 * Lab files are encrypted at rest with AES-256-GCM. New files start with the
 * TCENC1 magic; files written before this change are plain bytes and are
 * returned unchanged, so the seeded demo image keeps working.
 */

const MAGIC = Buffer.from("TCENC1", "ascii");
const IV_LEN = 12;
const TAG_LEN = 16;

export function isEncrypted(bytes: Buffer): boolean {
  return bytes.length > MAGIC.length && bytes.subarray(0, MAGIC.length).equals(MAGIC);
}

export function encryptBytes(plain: Buffer, key: Buffer = env.uploadKey): { bytes: Buffer; ivHex: string } {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { bytes: Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]), ivHex: iv.toString("hex") };
}

/** Returns the plaintext, or throws when the tag does not verify. */
export function decryptBytes(stored: Buffer, key: Buffer = env.uploadKey): Buffer {
  if (!isEncrypted(stored)) return stored;
  const iv = stored.subarray(MAGIC.length, MAGIC.length + IV_LEN);
  const tag = stored.subarray(MAGIC.length + IV_LEN, MAGIC.length + IV_LEN + TAG_LEN);
  const ciphertext = stored.subarray(MAGIC.length + IV_LEN + TAG_LEN);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
