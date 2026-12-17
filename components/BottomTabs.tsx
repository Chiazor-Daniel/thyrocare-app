"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/actions";

const items = [
  {
    href: "/today",
    label: "Today",
    icon: (
      <>
        <path d="M4.5 11.5 12 5l7.5 6.5" strokeLinejoin="round" />
        <path d="M6.5 10.5V19h11v-8.5" strokeLinejoin="round" />
      </>
    ),
  },
  {
    href: "/journal",
    label: "Journal",
    icon: (
      <>
        <rect x="5" y="4" width="14" height="16" rx="2" />
        <path d="M9 8.5h6M9 12h6M9 15.5h3.5" strokeLinecap="round" />
      </>
    ),
  },
  {
    href: "/records",
    label: "Records",
    icon: (
      <>
        <path d="M7 3.5h7.5L19 8v12.5H7z" strokeLinejoin="round" />
        <path d="M14.5 3.5V8H19" strokeLinejoin="round" />
        <path d="M10 12h6M10 15.5h4" strokeLinecap="round" />
      </>
    ),
  },
];


// The care loop lives on its own routes. The phone home carries a two-up
// control for them; the desktop rail needs the same two doors, or the only
// place a patient can find their care team is a link at the bottom of a page.
const careItems = [
  {
    href: "/prepare/share",
    label: "Care team",
    icon: (
      <>
        <circle cx="9.2" cy="8.8" r="3.1" />
        <path d="M3.6 19c.9-2.7 3-4.1 5.6-4.1s4.7 1.4 5.6 4.1" strokeLinecap="round" />
        <circle cx="16.6" cy="10" r="2.4" />
        <path d="M15.2 15.2c2.4-.2 4.3 1.1 5.2 3.4" strokeLinecap="round" />
      </>
    ),
  },
  {
    href: "/prepare",
    label: "Prepare visit",
    icon: (
      <>
        <rect x="5" y="5" width="14" height="15" rx="2" />
        <path d="M9.2 3.5h5.6V6H9.2z" strokeLinejoin="round" />
        <path d="M9 11h6M9 14.5h4" strokeLinecap="round" />
      </>
    ),
  },
];

export default function BottomTabs({ name, role }: { name: string; role: string }) {
  const path = usePathname();
  const isActive = (href: string) => {
    if (href === "/today") return path === "/today" || path === "/thyroid";
    if (href === "/prepare") return path === "/prepare" || path === "/prepare/preview";
    return path === href || path.startsWith(href + "/");
  };
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");

  return (
    <nav className="tabs" aria-label="Main">
      <div className="rail-head">
        <span className="brand">ThyroCare</span>
      </div>
      {items.map((it) => {
        const active = isActive(it.href);
        return (
          <Link key={it.href} href={it.href} replace className={"tab" + (active ? " active" : "")} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              {it.icon}
            </svg>
            <span>{it.label}</span>
            <span className="dot" />
          </Link>
        );
      })}
      <div className="rail-care">
        <span className="rail-label">Care</span>
        {careItems.map((it) => {
          const active = isActive(it.href);
          return (
            <Link key={it.href} href={it.href} className={"tab" + (active ? " active" : "")} aria-current={active ? "page" : undefined}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                {it.icon}
              </svg>
              <span>{it.label}</span>
              <span className="dot" />
            </Link>
          );
        })}
      </div>
      <Link href="/settings" className="tab tab--account" aria-label="Account and sign out" replace>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="12" cy="8" r="3.4" />
          <path d="M5.5 19c1.4-3.2 3.9-4.6 6.5-4.6s5.1 1.4 6.5 4.6" strokeLinecap="round" />
        </svg>
        <span>Account</span>
        <span className="dot" />
      </Link>
      <div className="rail-foot">
        <div className="rail-user">
          <span className="avatar">{initials}</span>
          <div>
            <div className="n">{name}</div>
            <div className="r">{role.charAt(0).toUpperCase() + role.slice(1)}</div>
          </div>
        </div>
        <form action={signOut}>
          <button className="switch" aria-label="Sign out">
            Sign out
          </button>
        </form>
      </div>
    </nav>
  );
}
