"use client";

import { useEffect } from "react";

/** Opening a conversation reads it. A short pause keeps the "New" mark visible long enough to notice. */
export default function MarkRead({ action, name, value }: { action: (formData: FormData) => Promise<void>; name: string; value: number }) {
  useEffect(() => {
    const id = setTimeout(() => {
      const fd = new FormData();
      fd.set(name, String(value));
      void action(fd);
    }, 1800);
    return () => clearTimeout(id);
  }, [action, name, value]);
  return null;
}
