"use client";

import { useId, useRef } from "react";

type Props = {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string | number>;
  title: string;
  body: string;
  confirm: string;
  trigger: string;
  className?: string;
};

/** A submit button that asks first, in a native modal dialog. */
export default function ConfirmSubmit({ action, fields, title, body, confirm, trigger, className }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return (
    <>
      <button className={className ?? "btn btn--danger btn--small"} type="button" onClick={() => ref.current?.showModal()}>
        {trigger}
      </button>
      <dialog
        ref={ref}
        className="confirm"
        aria-labelledby={titleId}
        onClick={(e) => {
          if (e.target === ref.current) ref.current?.close();
        }}
      >
        <h2 id={titleId}>{title}</h2>
        <p>{body}</p>
        <div className="confirm-actions">
          <button className="btn btn--secondary" type="button" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <form action={action}>
            {Object.entries(fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <button className="btn btn--danger" type="submit">
              {confirm}
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
