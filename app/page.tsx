import { redirect } from "next/navigation";
import { getUser, homeFor } from "@/lib/session";

export default async function Home() {
  const u = await getUser();
  redirect(await homeFor(u));
}
