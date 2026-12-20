"use client";

import { useActionState } from "react";

type Result = { ok?: true; error?: string } | null;

type Props = {
  action: (prev: Result, formData: FormData) => Promise<Result>;
  hidden: { name: string; value: number };
  id: string;
  label: string;
  placeholder: string;
  help: string;
  submitLabel: string;
  small?: boolean;
};

/** Sends in place: the page does not navigate, the field clears itself and the thread refreshes. */
export default function MessageComposer({ action, hidden, id, label, placeholder, help, submitLabel, small }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="form-grid reply-form">
      <input type="hidden" name={hidden.name} value={hidden.value} />
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea id={id} className="input" name="body" rows={2} maxLength={2000} required placeholder={placeholder} />
        <span className="form-help">{help}</span>
      </div>
      <div className="form-actions">
        <button className={`btn btn--primary${small ? " btn--small" : ""}`} type="submit" disabled={pending}>
          {pending ? "Sending…" : submitLabel}
        </button>
        <span className="small muted" role="status" aria-live="polite">
          {state?.error ?? (state?.ok && !pending ? "Sent" : "")}
        </span>
      </div>
    </form>
  );
}
