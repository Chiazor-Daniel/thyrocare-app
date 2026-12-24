"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import Logo from "@/components/Logo";
import IconButton from "@/components/IconButton";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/actions";

const items = [
  {
    href: "/thyroid",
    label: "Home",
    icon: (
      <>
        <ellipse cx="8.3" cy="12" rx="3.6" ry="5.2" />
        <ellipse cx="15.7" cy="12" rx="3.6" ry="5.2" />
      </>
    ),
  },
  {
    href: "/journal",
    label: "Timeline",
    icon: (
      <>
        <path d="M4 16.5 9 10l4 4 7-8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="9" cy="10" r="1.6" />
        <circle cx="13" cy="14" r="1.6" />
        <path d="M4 20.5h16" strokeLinecap="round" />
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
  {
    href: "/care/access",
    label: "Care",
    mobileOnly: true,
    icon: (
      <>
        <circle cx="9.2" cy="8.8" r="3.1" />
        <path d="M3.6 19c.9-2.7 3-4.1 5.6-4.1s4.7 1.4 5.6 4.1" strokeLinecap="round" />
        <circle cx="16.6" cy="10" r="2.4" />
        <path d="M15.2 15.2c2.4-.2 4.3 1.1 5.2 3.4" strokeLinecap="round" />
      </>
    ),
  },
];

const careItems = [
  {
    href: "/care/access",
    label: "Sharing",
    icon: (
      <>
        <path d="M8 11V7a4 4 0 0 1 8 0v4" strokeLinecap="round" />
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M12 15v2" strokeLinecap="round" />
      </>
    ),
  },
  {
    href: "/care/messages",
    label: "Messages",
    icon: (
      <path d="M4.5 6.5h15v10h-8l-4.5 3v-3H4.5z" strokeLinejoin="round" />
    ),
  },
  {
    href: "/prepare",
    label: "Visits",
    icon: (
      <>
        <rect x="5" y="5" width="14" height="15" rx="2" />
        <path d="M9.2 3.5h5.6V6H9.2z" strokeLinejoin="round" />
        <path d="M9 11h6M9 14.5h4" strokeLinecap="round" />
      </>
    ),
  },
];

const clinicianItems = [
  {
    href: "/clinician",
    label: "Patients",
    icon: items[3]!.icon,
  },
  { href: "/clinician/messages", label: "Messages", icon: careItems[1]!.icon },
  {
    href: "/clinician/invite",
    label: "Add patient",
    icon: (
      <>
        <circle cx="10" cy="8.4" r="3.3" />
        <path d="M3.8 19c1-3 3.4-4.5 6.2-4.5 1.3 0 2.5.3 3.5.9" strokeLinecap="round" />
        <path d="M18 14v6M15 17h6" strokeLinecap="round" />
      </>
    ),
  },
];

const RAIL_KEY = "tc-rail-collapsed";
const subscribeRail = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener("tc-rail", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("tc-rail", cb);
  };
};
const railCollapsed = () => {
  try {
    return localStorage.getItem(RAIL_KEY) === "1";
  } catch {
    return false;
  }
};

export default function BottomTabs({
  name,
  role,
  badges = {},
}: {
  name: string;
  role: string;
  badges?: Record<string, number>;
}) {
  const path = usePathname();
  const staff = role === "clinician";
  const main: { href: string; label: string; icon: React.ReactNode; mobileOnly?: boolean }[] = staff ? clinicianItems : items;
  const home = staff ? "/clinician" : "/thyroid";
  const account = staff ? "/clinician/account" : "/settings";
  const collapsed = useSyncExternalStore(subscribeRail, railCollapsed, () => false);
  const toggleRail = () => {
    try {
      localStorage.setItem(RAIL_KEY, collapsed ? "0" : "1");
    } catch {}
    window.dispatchEvent(new Event("tc-rail"));
  };
  const isActive = (href: string) => {
    if (href === "/clinician") return path === href || path.startsWith("/clinician/patients");
    if (href === "/prepare") return path === "/prepare" || path.startsWith("/prepare/");
    if (href === "/thyroid")
      return (
        path === "/thyroid" ||
        path === "/medications" ||
        path === "/check-in" ||
        path === "/start"
      );
    return path === href || path.startsWith(href + "/");
  };
  const initials = name
    .replace(/^Dr\.? /, "")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
  // Notices belong to the bell; counting them here too would show one thing twice.
  const careMobileBadge = badges["/care/messages"] ?? 0;

  return (
    <nav className="tabs" aria-label="Main" data-collapsed={collapsed}>
      <div className="rail-head">
        <Link href={home} className="brand" aria-label="ThyroCare home" title="ThyroCare">
          <Logo size={30} />
          <span className="brand-word">ThyroCare</span>
        </Link>
        <IconButton
          icon={collapsed ? "chevronRight" : "chevronLeft"}
          label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="rail-toggle"
          aria-expanded={!collapsed}
          onClick={toggleRail}
        />
      </div>
      {main.map((it) => {
        const active = it.mobileOnly ? path.startsWith("/care") || path.startsWith("/prepare") : isActive(it.href);
        const count = it.mobileOnly ? careMobileBadge : (badges[it.href] ?? 0);
        return (
          <Link
            key={it.href}
            href={it.href}
            title={it.label}
            className={"tab" + (active ? " active" : "") + (it.mobileOnly ? " tab--mobile-care" : "")}
            aria-current={active ? "page" : undefined}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              {it.icon}
            </svg>
            <span>{it.label}</span>
            {count > 0 && <span className="nav-count" aria-label={`${count} unread`}>{count}</span>}
            <span className="dot" />
          </Link>
        );
      })}
      {!staff && <div className="rail-care">
        <span className="rail-label">Care</span>
        {careItems.map((it) => {
          const active = isActive(it.href);
          const count = badges[it.href] ?? 0;
          return (
            <Link key={it.href} href={it.href} title={it.label} className={"tab" + (active ? " active" : "")} aria-current={active ? "page" : undefined}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                {it.icon}
              </svg>
              <span>{it.label}</span>
              {count > 0 && <span className="nav-count" aria-label={`${count} unread`}>{count}</span>}
              <span className="dot" />
            </Link>
          );
        })}
      </div>}
      <Link href={account} className={"tab tab--account" + (path === account ? " active" : "")} aria-label="Account and sign out" aria-current={path === account ? "page" : undefined}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="12" cy="8" r="3.4" />
          <path d="M5.5 19c1.4-3.2 3.9-4.6 6.5-4.6s5.1 1.4 6.5 4.6" strokeLinecap="round" />
        </svg>
        <span>Account</span>
        <span className="dot" />
      </Link>
      <div className="rail-foot">
        <Link
          href={account}
          className={"rail-user" + (path === account ? " active" : "")}
          aria-label="Profile and account settings"
          aria-current={path === account ? "page" : undefined}
        >
          <span className="avatar">{initials}</span>
          <div>
            <div className="n">{name}</div>
            <div className="r">{role.charAt(0).toUpperCase() + role.slice(1)} </div>
          </div>
        </Link>
        <form action={signOut}>
          <button className="switch" aria-label="Sign out">Sign out</button>
        </form>
      </div>
    </nav>
  );
}
