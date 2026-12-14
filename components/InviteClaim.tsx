"use client";

import { useActionState } from "react";

type State = { error?: string };

/** Claims a code issued by the other side of the care relationship. */
export default function InviteClaim({
  action,
  title,
  blurb,
  cta,
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  title: string;
  blurb: string;
  cta: string;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, {});

  return (
    <form action={formAction} className="form-grid">
      <span className="card-title">{title}</span>
      <p className="small muted">{blurb}</p>
      <div className="field">
        <label htmlFor="invite-code" className="field-label">
          Code
        </label>
        <input
          id="invite-code"
          className="input invite-code"
          name="code"
          placeholder="ABCD2345"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          required
        />
      </div>
      <button className="btn btn--secondary" type="submit" disabled={pending}>
        {pending ? "Checking…" : cta}
      </button>
      {state.error && (
        <div className="toast toast--error" role="alert">
          {state.error}
        </div>
      )}
    </form>
  );
}
