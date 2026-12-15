"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/admin/providers/action-state";

type Props = {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  submitLabel: string;
  pendingLabel?: string;
  danger?: boolean;
  className?: string;
  children?: React.ReactNode;
};

/** Server-action form that surfaces success/error (and one-time secrets) inline, without a page reload. */
export function AdminActionForm({ action, submitLabel, pendingLabel, danger, className, children }: Props) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className={cn("space-y-3", className)}>
      {children}
      <SubmitButton
        pendingLabel={pendingLabel}
        className={cn("rounded-lg px-4 py-2 text-sm font-medium text-white", danger ? "bg-rose-700" : "bg-slate-950")}
      >
        {submitLabel}
      </SubmitButton>
      {state && (
        <p role={state.ok ? "status" : "alert"} className={cn("rounded-lg p-3 text-sm", state.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800")}>
          {state.message}
        </p>
      )}
      {state?.secret && (
        <label className="block text-xs text-slate-500">
          À copier maintenant, il ne sera plus affiché.
          <input readOnly value={state.secret} onFocus={(e) => e.currentTarget.select()} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900" />
        </label>
      )}
    </form>
  );
}
