"use client";

import { useActionState } from "react";

type State = { error?: string };

/** Claims a code issued by the other side of the care relationship. */
export default function InviteClaim({
  action,
  after,
  cta,
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  /** What happens the moment the code is accepted. */
  after: string;
  cta: string;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, {});
  return (
    <form action={formAction} className="form-flow">
      <div className="field">
        <label htmlFor="invite-code">Code</label>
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
          aria-invalid={state.error ? true : undefined}
          aria-describedby="invite-code-help"
        />
        <span id="invite-code-help" className={state.error ? "form-help form-help--error" : "form-help"} role={state.error ? "alert" : undefined}>
          {state.error ?? after}
        </span>
      </div>
      <button className="btn btn--primary btn--block" type="submit" disabled={pending}>{pending ? "Checking…" : cta}</button>
    </form>
  );
}
