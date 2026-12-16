"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { SubmitButton } from "@/components/SubmitButton";
import { setProviderActive } from "@/lib/admin/providers/actions";

/** Admin-only: enables the salon's Glaura account (same action as /admin/prestataires « Activer »). */
export function GoLiveButton({ providerId }: { providerId: string }) {
  const [state, formAction] = useActionState(setProviderActive, null);
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="providerId" value={providerId} />
      <input type="hidden" name="enable" value="true" />
      <SubmitButton
        pendingLabel="Mise en ligne…"
        className="rounded-lg border border-emerald-300 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
      >
        Mettre en ligne
      </SubmitButton>
      {state && !state.ok && <span role="alert" className="text-xs text-rose-700">{state.message}</span>}
    </form>
  );
}
