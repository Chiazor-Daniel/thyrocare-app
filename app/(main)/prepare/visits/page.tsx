import { redirect } from "next/navigation";

/** Visits and the summary builder are one page now; keep old links, notices and toasts working. */
export default async function VisitsRedirect({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const q = new URLSearchParams(await searchParams).toString();
  redirect(`/prepare${q ? `?${q}` : ""}`);
}
