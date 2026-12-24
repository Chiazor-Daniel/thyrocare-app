"use client";

export default function PrintButton() {
  return (
    <button className="btn btn--secondary btn--small no-print" type="button" onClick={() => window.print()}>
      Print
    </button>
  );
}
