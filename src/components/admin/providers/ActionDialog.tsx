"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

type Props = {
  /** Trigger content (icon + label). */
  trigger: ReactNode;
  /** Accessible name when the trigger has no text. */
  triggerLabel?: string;
  triggerClassName?: string;
  title: string;
  subtitle?: string;
  /** Mounted only while the dialog is open (forms reset on close; lazy loaders run on open). */
  children: ReactNode;
};

/** Trigger button + modal dialog (portal, Escape and backdrop click to close). */
export function ActionDialog({ trigger, triggerLabel, triggerClassName, title, subtitle, children }: Props) {
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <>
      <button type="button" aria-label={triggerLabel} aria-haspopup="dialog" onClick={() => setOpen(true)} className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950", triggerClassName)}>
        {trigger}
      </button>
      {open && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/35 px-4 py-10"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-2xl rounded-xl border border-slate-300 bg-white shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div className="min-w-0">
                <h2 id={titleId} className="text-lg font-semibold text-slate-950">{title}</h2>
                {subtitle && <p className="mt-0.5 truncate text-sm text-slate-500">{subtitle}</p>}
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Fermer</button>
            </div>
            <div className="space-y-4 px-6 py-5">{children}</div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
