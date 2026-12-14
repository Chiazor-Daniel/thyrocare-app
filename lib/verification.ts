import { env } from "./env";
import { fetchWithRetry } from "./resilience";

/**
 * Clinician verification adapter. With no registry configured the clinic
 * administrator's attestation is the source of truth (the demo/default). Set
 * CLINICIAN_VERIFY_URL to POST `{name, licenseId}` to an external registry and
 * accept `{verified: boolean, reference?: string}`.
 */

export type VerificationSource = "registry" | "clinic";

export type VerificationResult = {
  verified: boolean;
  source: VerificationSource;
  reference: string | null;
  error?: string;
};

export async function verifyRegistration(input: { name: string; licenseId: string }): Promise<VerificationResult> {
  if (!env.clinicianVerifyUrl) {
    return { verified: true, source: "clinic", reference: null };
  }

  try {
    const res = await fetchWithRetry(
      env.clinicianVerifyUrl,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(env.clinicianVerifyToken ? { authorization: `Bearer ${env.clinicianVerifyToken}` } : {}),
        },
        body: JSON.stringify(input),
      },
      { retries: 1, timeoutMs: 5000 }
    );
    if (!res.ok) {
      return { verified: false, source: "registry", reference: null, error: `Registry returned HTTP ${res.status}` };
    }
    const data = (await res.json()) as { verified?: unknown; reference?: unknown };
    if (data.verified !== true) {
      return { verified: false, source: "registry", reference: null, error: "Registry did not verify that registration" };
    }
    return { verified: true, source: "registry", reference: typeof data.reference === "string" ? data.reference : null };
  } catch (err) {
    return {
      verified: false,
      source: "registry",
      reference: null,
      error: err instanceof Error ? err.message : "Registry unavailable",
    };
  }
}
