import { STATUS_LABEL } from "@/lib/rules";

export default function StatusPill({ status }: { status: string }) {
  return <span className={`pill pill--${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}
