"use client";

export default function PrintButton() {
  return (
    <button className="btn btn--primary btn--block no-print" type="button" onClick={() => window.print()}>
      Print or save as PDF
    </button>
  );
}
