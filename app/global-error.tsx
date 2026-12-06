"use client";

import { useEffect } from "react";

/** Last line of defence: replaces <html> when the root layout itself fails. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#0d1214", color: "#f4f8fa", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 560, margin: "0 auto", padding: "18vh 24px" }}>
          <h1 style={{ fontSize: 28, letterSpacing: "-0.02em" }}>ThyroCare could not start</h1>
          <p style={{ lineHeight: 1.55, color: "#9fb2b9" }}>
            Your saved records are on this device and were not changed.
            {error.digest ? ` Reference: ${error.digest}` : ""}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{ height: 44, padding: "0 18px", borderRadius: 10, border: 0, background: "#ffad71", color: "#12181a", fontWeight: 600 }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
