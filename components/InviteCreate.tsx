"use client";

import { useActionState } from "react";

type State = { error?: string; code?: string; expiresAt?: string };

/**
 * Creates a one-time code. The plaintext code exists only in this response;
 * the server stores a hash, so it cannot be shown again.
 */
export default function InviteCreate({
  action,
  title,
  blurb,
  allowAmend = false,
  cta = "Create a code",
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  title: string;
  blurb: string;
  allowAmend?: boolean;
  cta?: string;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, {});

  return (
    <form action={formAction} className="form-grid">
      <span className="card-title">{title}</span>
      <p className="small muted">{blurb}</p>
      <div className="field">
        <span className="field-label">The code lets them see</span>
        <p className="check" style={{ cursor: "default" }}>
          <span>Summary: symptoms, doses and trends (always included)</span>
        </p>
        <label className="check">
          <input type="checkbox" name="labs" defaultChecked />
          <span>Lab results</span>
        </label>
        <label className="check">
          <input type="checkbox" name="originalFiles" />
          <span>Original lab files</span>
        </label>
        {allowAmend && (
          <label className="check">
            <input type="checkbox" name="amend" />
            <span>Medication changes</span>
          </label>
        )}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="invite-days">
          Access lasts
        </label>
        <select id="invite-days" className="input" name="days" defaultValue="7">
          <option value="1">1 day</option>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
        </select>
      </div>
      <button className="btn btn--primary" type="submit" disabled={pending}>
        {pending ? "Creating…" : cta}
      </button>
      {state.error && (
        <div className="toast toast--error" role="alert">
          {state.error}
        </div>
      )}
      {state.code && (
        <div className="toast" role="status">
          <div>
            Send them this code: <b className="invite-code">{state.code}</b>
          </div>
          <div className="tiny" style={{ marginTop: 6 }}>
            Valid for 48 hours, single use. It is not shown again — cancel and create another if you lose it.
          </div>
        </div>
      )}
    </form>
  );
}
