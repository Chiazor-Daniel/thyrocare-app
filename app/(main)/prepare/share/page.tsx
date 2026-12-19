import { redirect } from "next/navigation";

/** Compatibility route: care now has dedicated Access, Messages and Updates pages. */
export default function LegacyShare() {
  redirect("/care/access");
}
