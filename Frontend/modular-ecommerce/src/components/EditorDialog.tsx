'use client';

import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

export default function EditorDialog({
  title, open, onClose, children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (open && !panel.open) {
      panel.showModal();
      heading.current?.focus();
    } else if (!open && panel.open) {
      panel.close();
    }
  }, [open]);

  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-indigo-400/35 bg-[#000b1a] p-4 text-white shadow-2xl backdrop:bg-black/65 sm:p-7">
      <h2 ref={heading} id={titleId} tabIndex={-1} className="mb-5 text-xl font-bold text-indigo-200">{title}</h2>
      {children}
    </dialog>
  );
}
