"use client";

import { useState } from "react";

/** A one-time setup link the administrator hands over when no email service is connected. */
export default function CopyLink({ url, who }: { url: string; who: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-card" role="status">
      <h2 className="section-title">Send this link to {who}</h2>
      <p>They choose their own password with it. It works once, for 3 days, and is only shown now. No email was sent.</p>
      <div className="copy-row">
        <input className="input" readOnly value={url} aria-label="One-time setup link" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn--primary btn--small" onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false))}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
