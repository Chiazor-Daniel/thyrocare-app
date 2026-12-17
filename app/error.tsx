"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // The server log carries the full detail; the browser only needs the digest.
    console.error(error);
  }, [error]);

  return (
    <main className="page">
      <header className="topbar">
        <div className="brand">ThyroCare</div>
      </header>
      <h1 className="page-title">Something didn&apos;t load</h1>
      <p className="page-sub">
        Your saved records are safe. This page failed while fetching or drawing them.
        {error.digest ? ` Reference: ${error.digest}` : ""}
      </p>
      <div className="wrap wrap--read">
        <section className="card">
          <span className="card-title">Try again</span>
          <p className="small muted">If it keeps failing, the record list below is still the best place to start.</p>
          <div className="ci-actions" style={{ marginTop: 14 }}>
            <button className="btn btn--primary" type="button" onClick={reset}>
              Retry this page
            </button>
            <Link className="btn btn--secondary" href="/thyroid">
              Go to my thyroid
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
