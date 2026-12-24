import Link from "next/link";
import { signOut } from "@/app/actions";
import { env } from "@/lib/env";
import Logo from "@/components/Logo";

/** Both administrator roles share one top bar and one line about what they cannot see. */
export default function AdminHead({ email, title, sub }: { email: string; title: string; sub: string }) {
  return (
    <>
      <div className="admin-bar">
        <span className="brand"><Logo size={30} /> ThyroCare</span>
        <span className="admin-who">{email}</span>
        {env.demoMode && <Link className="btn btn--ghost" href="/sign-in?demo=1">Switch account</Link>}
        <form action={signOut}><button className="btn btn--secondary btn--small" type="submit">Sign out</button></form>
      </div>
      <header className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-sub">{sub}</p>
        </div>
      </header>
    </>
  );
}
