"use client";

import { useState } from "react";

export function ViewAsButton({ userId, className }: { userId: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    const res = await fetch("/api/impersonation/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId }) });
    if (res.ok) window.location.href = "/dashboard";
    else {
      setBusy(false);
      alert("Impossible d’ouvrir la vue de ce membre.");
    }
  }
  return <button type="button" onClick={start} disabled={busy} className={className}>Voir en tant que</button>;
}

export function ViewAsStopButton() {
  const [busy, setBusy] = useState(false);
  async function stop() {
    setBusy(true);
    await fetch("/api/impersonation/stop", { method: "POST" });
    window.location.href = "/administration";
  }
  return <button type="button" onClick={stop} disabled={busy} className="rounded-md bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60">Quitter</button>;
}
