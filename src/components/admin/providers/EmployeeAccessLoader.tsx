"use client";

import { useCallback, useEffect, useState } from "react";
import { loadEmployeeAccessAction } from "@/lib/admin/providers/actions";
import type { EmployeeAccessResult } from "@/lib/admin/providers/detail";
import { EmployeeAccessList } from "./EmployeeAccessList";

/** Loads the employee accesses (a gateway call) when mounted, i.e. when its dialog opens. */
export function EmployeeAccessLoader({ uid }: { uid: string }) {
  const [access, setAccess] = useState<EmployeeAccessResult | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => { setAccess(null); setNonce((n) => n + 1); }, []);

  useEffect(() => {
    let cancelled = false;
    loadEmployeeAccessAction(uid)
      .then((r) => { if (!cancelled) setAccess(r); })
      .catch(() => { if (!cancelled) setAccess({ ok: false, error: "Impossible de charger les accès employés." }); });
    return () => { cancelled = true; };
  }, [uid, nonce]);

  if (!access) return <p role="status" className="text-sm text-slate-500">Chargement des accès…</p>;
  return (
    <div className="space-y-4">
      <EmployeeAccessList uid={uid} access={access} />
      <button type="button" onClick={reload} className="text-xs text-slate-500 underline">Actualiser la liste</button>
    </div>
  );
}
