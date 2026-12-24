"use client";

/** A filter form that applies itself on change: no "Apply" to remember. */
export default function AutoSubmit({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <form method="get" className={className} onChange={(e) => e.currentTarget.requestSubmit()}>
      {children}
    </form>
  );
}
