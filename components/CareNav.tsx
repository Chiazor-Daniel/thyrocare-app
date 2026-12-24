"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Updates moved to the bell at the top right; `updates` is kept so existing callers still compile.
export default function CareNav({ messages = 0 }: { messages?: number; updates?: number }) {
  const path = usePathname();
  const tabs = [
    { href: "/care/access", label: "Sharing", badge: 0 },
    { href: "/care/messages", label: "Messages", badge: messages },
    { href: "/prepare", label: "Visits", badge: 0 },
  ];
  return (
    <nav className="care-nav" aria-label="Care sections">
      {tabs.map((t) => {
        const active = path === t.href || path.startsWith(t.href + "/");
        return (
          <Link key={t.href} href={t.href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
            {t.label}
            {t.badge > 0 && (
              <span className="nav-count" aria-label={`${t.badge} unread`}>
                {t.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
