import Link from "next/link";

/** Top-right entry to the Updates inbox, with an unread count. */
export default function NotificationBell({ href, count, className = "" }: { href: string; count: number; className?: string }) {
  return (
    <Link
      href={href}
      className={`bell${count > 0 ? " bell--unread" : ""}${className ? ` ${className}` : ""}`}
      aria-label={count > 0 ? `Updates, ${count} unread` : "Updates"}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="M6 8a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6Z" strokeLinejoin="round" />
        <path d="M10 19a2 2 0 0 0 4 0" strokeLinecap="round" />
      </svg>
      {count > 0 && <span className="bell-count" aria-hidden="true">{count > 9 ? "9+" : count}</span>}
    </Link>
  );
}
