"use client";

import { useState, useTransition } from "react";
import { AI_NOTE } from "@/lib/ai";

type Result = { text?: string; error?: string };

export default function AiAssist({ label, action }: { label: string; action: () => Promise<Result> }) {
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="ai-assist">
      <button className="btn btn--secondary btn--small no-print" type="button" disabled={pending} onClick={() => start(async () => setResult(await action()))}>
        {pending ? "Writing…" : label}
      </button>
      <div aria-live="polite">
        {result?.error && <p className="small muted" role="status">{result.error}</p>}
        {result?.text && (
          <div className="ai-note">
            <span className="pill">AI-written</span>
            <p>{result.text}</p>
            <p className="tiny muted">{AI_NOTE}</p>
          </div>
        )}
      </div>
    </div>
  );
}
