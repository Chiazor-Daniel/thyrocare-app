import pino, { type Logger } from "pino";
import { env } from "./env";

/**
 * One JSON logger for server code. Every path that could carry a credential,
 * session cookie, lab note or MFA code is redacted before it leaves the process.
 */

export const REDACT_PATHS = [
  "password",
  "cookie",
  "authorization",
  "token",
  "secret",
  "note",
  "req.headers.cookie",
  "req.headers.authorization",
  "res.headers['set-cookie']",
  "*.cookie",
  "*.authorization",
  "*.password",
  "*.password_hash",
  "*.token",
  "*.secret",
  "*.mfa_secret",
  "*.code",
  "*.note",
];

export type { Logger };

const key = "__tcLogger" as const;
const store = globalThis as unknown as { [key]?: Logger };

export const log: Logger =
  store[key] ??
  pino({
    level: env.logLevel,
    base: { service: "thyrocare", env: env.nodeEnv },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  });

store[key] = log;
