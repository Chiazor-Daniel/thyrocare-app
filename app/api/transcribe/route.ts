import { userFromRequest } from "@/lib/session";
import { transcribe, voiceAvailable } from "@/lib/deepgram";
import { consume } from "@/lib/rate-limit";
import { audit } from "@/lib/db";

export const dynamic = "force-dynamic";

const MAX_BYTES = 6 * 1024 * 1024;

export async function POST(req: Request) {
  const u = userFromRequest(req);
  if (!u || u.role !== "patient") return Response.json({ error: "Sign in required" }, { status: 401 });
  if (!voiceAvailable()) return Response.json({ error: "Voice is not set up on this server." }, { status: 503 });

  const type = (req.headers.get("content-type") ?? "").split(";")[0];
  if (!type.startsWith("audio/")) return Response.json({ error: "Send an audio recording." }, { status: 415 });
  const limit = consume(`voice:${u.id}`, 240, 10 * 60_000);
  if (!limit.ok) return Response.json({ error: "Please wait a few minutes before recording again." }, { status: 429 });

  const audio = await req.arrayBuffer();
  if (audio.byteLength < 1000) return Response.json({ error: "That recording was empty. Try again." }, { status: 400 });
  if (audio.byteLength > MAX_BYTES) return Response.json({ error: "That recording is too long. Keep it under a minute." }, { status: 413 });

  const text = await transcribe(audio, req.headers.get("content-type") ?? type);
  audit(u.id, u.id, "voice.transcribed", "patient", u.id, { bytes: audio.byteLength, ok: Boolean(text) });
  if (!text) return Response.json({ error: "We could not hear that clearly. Try again, or type instead." }, { status: 502 });
  return Response.json({ text });
}
