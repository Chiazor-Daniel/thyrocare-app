"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/actions";

const items = [
  {
    href: "/thyroid",
    label: "Thyroid",
    icon: (
      <>
        <ellipse cx="8.3" cy="12" rx="3.6" ry="5.2" />
        <ellipse cx="15.7" cy="12" rx="3.6" ry="5.2" />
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

export default function BottomTabs({ name, role }: { name: string; role: string }) {
  const path = usePathname();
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
        const active = path === it.href || path.startsWith(it.href + "/");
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
