import { env } from "@/lib/env";
import { fetchWithRetry } from "@/lib/resilience";

export const voiceAvailable = () => Boolean(env.deepgramKey);

/** Sends one short recording to Deepgram and returns its transcript. The audio is not kept. */
export async function transcribe(audio: ArrayBuffer, contentType: string): Promise<string | null> {
  if (!env.deepgramKey) return null;
  try {
    const r = await fetchWithRetry(
      "https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&language=en",
      { method: "POST", headers: { Authorization: `Token ${env.deepgramKey}`, "content-type": contentType }, body: audio },
      { retries: 1, timeoutMs: 30_000 }
    );
    if (!r.ok) return null;
    const data = (await r.json()) as { results?: { channels?: { alternatives?: { transcript?: string }[] }[] } };
    return data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() || null;
  } catch {
    return null;
  }
}
