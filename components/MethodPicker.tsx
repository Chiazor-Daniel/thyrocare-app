import Link from "next/link";

export type Method<K extends string> = { key: K; label: string; hint: string; disabled?: boolean };

/** Step one of a two-step flow: pick a way, then land on a page that shows only that way. */
export default function MethodPicker<K extends string>({ base, methods, label }: { base: string; methods: Method<K>[]; label: string }) {
  return (
    <nav className="method-list" aria-label={label}>
      {methods.map((m) => (
        <Link key={m.key} href={`${base}?method=${m.key}`} className="method" aria-disabled={m.disabled || undefined}>
          <span className="method-title">{m.label}</span>
          <span className="method-hint">{m.hint}</span>
        </Link>
      ))}
    </nav>
  );
}
