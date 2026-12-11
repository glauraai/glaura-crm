"use client";
import { useState } from "react";

// Ticks every row checkbox of the page; dispatches `change` so selection counters update.
export function ProspectSelection({ ids, formId }: { ids: string[]; formId: string }) {
  const [checked, setChecked] = useState(false);
  return <label className="flex min-h-9 items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={checked} onChange={e => {
    setChecked(e.target.checked);
    document.querySelectorAll<HTMLInputElement>(`input[name="stop"][form="${formId}"]`).forEach(input => {
      if (!ids.includes(input.value) || input.checked === e.target.checked) return;
      input.checked = e.target.checked;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }} />Sélectionner cette page</label>;
}
