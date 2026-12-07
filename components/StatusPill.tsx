import { STATUS_LABEL } from "@/lib/rules";

export default function StatusPill({ status }: { status: string }) {
  return (
    <span className={`pill pill--${status}`}>
      {status === "taken" && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
