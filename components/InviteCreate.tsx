"use client";

import { useActionState } from "react";
import CopyCode from "@/components/CopyCode";
import ShareFields from "@/components/ShareFields";

type State = { error?: string; code?: string; expiresAt?: string };

/**
 * Creates a one-time code. The plaintext code exists only in this response; the server stores a hash,
 * so it cannot be shown again. Once a code exists the form steps aside: the code is the only thing left to do.
 */
export default function InviteCreate({
  action,
  who,
  allowAmend = false,
  proposed = false,
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  who: string;
  allowAmend?: boolean;
  /** A clinician proposes; the patient's own words ("your check-ins") would be wrong here. */
  proposed?: boolean;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, {});
  if (state.code) return <CopyCode code={state.code} />;
  return (
    <form action={formAction} className="form-flow">
      <ShareFields names={{ labs: "labs", files: "originalFiles", amend: allowAmend ? "amend" : undefined }} who={who} proposed={proposed} />
      {state.error && <div className="toast toast--error" role="alert">{state.error}</div>}
      <button className="btn btn--primary btn--block" type="submit" disabled={pending}>{pending ? "Creating…" : "Create code"}</button>
    </form>
  );
}
