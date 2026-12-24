"use client";

import { useActionState } from "react";

type Result = { ok?: true; error?: string } | null;

type Props = {
  action: (prev: Result, formData: FormData) => Promise<Result>;
  hidden: { name: string; value: number };
  id: string;
  label: string;
  placeholder: string;
  submitLabel: string;
};

/** Sends in place: the page does not navigate, the field clears itself and the thread refreshes. */
export default function MessageComposer({ action, hidden, id, label, placeholder, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="reply-form">
      <input type="hidden" name={hidden.name} value={hidden.value} />
      <label className="sr-only" htmlFor={id}>{label}</label>
      <textarea
        id={id}
        className="input"
        name="body"
        rows={1}
        maxLength={2000}
        required
        placeholder={placeholder}
        onKeyDown={(e) => {
          // Enter sends where there is a real keyboard; Shift+Enter always breaks the line.
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !matchMedia("(hover: hover)").matches) return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }}
      />
      <button className="btn btn--primary" type="submit" disabled={pending}>{pending ? "Sending…" : submitLabel}</button>
      {state?.error && <span className="small reply-error" role="alert">{state.error}</span>}
    </form>
  );
}
