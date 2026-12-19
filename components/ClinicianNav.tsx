"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/clinician", label: "Worklist", exact: true },
  { href: "/clinician/messages", label: "Messages", badgeKey: "messages" as const },
  { href: "/clinician/notifications", label: "Updates", badgeKey: "updates" as const },
  { href: "/clinician/invite", label: "Invite / claim" },
];

export default function ClinicianNav({ messages = 0, updates = 0 }: { messages?: number; updates?: number }) {
  const path = usePathname();
  const counts = { messages, updates };
  return (
    <nav className="staff-nav" aria-label="Clinician">
      {links.map((l) => {
        const active = l.exact
          ? path === l.href || (l.href === "/clinician" && path.startsWith("/clinician/patients/"))
          : path === l.href || path.startsWith(l.href + "/");
        const count = l.badgeKey ? counts[l.badgeKey] : 0;
        return (
          <Link key={l.href} href={l.href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
            {l.label}
            {count > 0 && <span className="nav-count" aria-label={`${count} unread`}>{count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
