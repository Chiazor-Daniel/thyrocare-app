"use client";

import { useState } from "react";

/** A one-time code, large enough to read out loud, with a copy button. */
export default function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-card" role="status">
      <span className="code-label">Your one-time code</span>
      <b className="code-value">{code}</b>
      <button
        type="button"
        className="btn btn--secondary btn--small"
        onClick={() => navigator.clipboard?.writeText(code).then(() => setCopied(true), () => setCopied(false))}
      >
        {copied ? "Copied" : "Copy code"}
      </button>
      <p>Works once, for 48 hours. It is only shown now, so copy it before you leave this page.</p>
    </div>
  );
}
