import Link from "next/link";
import { signOut } from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { isGrantableClinician } from "@/lib/access";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { ClinicianProfileRow } from "@/lib/types";

export default async function ClinicianAccount() {
  const u = await requireClinician();
  const profile = db.prepare("SELECT * FROM clinician_profiles WHERE user_id = ?").get(u.id) as ClinicianProfileRow | undefined;
  const verified = isGrantableClinician(u.id);

  return (
    <main className="page">
      <header className="page-head"><div><h1 className="page-title">{u.display_name}</h1></div></header>
      <div className="wrap">
        <dl className="facts">
          <div><dt>Role</dt><dd>{profile?.title ?? "Clinician"}</dd></div>
          <div><dt>Clinic</dt><dd>{profile?.clinic ?? "No clinic"}</dd></div>
          <div><dt>Registration</dt><dd>{verified ? `Verified${profile?.license_id ? `, ${profile.license_id}` : ""}` : "Not verified yet"}<small>{verified ? "Patients can choose you by name" : "Your clinic administrator does this"}</small></dd></div>
          <div><dt>Email</dt><dd>{u.email}</dd></div>
        </dl>
        <div className="row-actions">
          <form action={signOut}><button className="btn btn--secondary btn--small" type="submit">Sign out</button></form>
          {env.demoMode && <Link className="btn btn--ghost" href="/sign-in?demo=1">Switch demo account</Link>}
        </div>
      </div>
    </main>
  );
}
