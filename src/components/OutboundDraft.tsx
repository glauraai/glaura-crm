"use client";

import { useState } from "react";
import { CopyTextButton } from "@/components/CopyTextButton";

/** Empty, editable DM draft (no suggested text). The textarea belongs to the "Marquer envoyé" form via `formId`. */
export function OutboundDraft({ salonName, formId }: { salonName: string; formId: string }) {
  const [text, setText] = useState("");
  return <>
    <textarea name="text" form={formId} aria-label={`Message pour ${salonName}`} value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={4} placeholder="Écris ton message…" className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
    {text.trim() ? <CopyTextButton text={text} /> : null}
  </>;
}
