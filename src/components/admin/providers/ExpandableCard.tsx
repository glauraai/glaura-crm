"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "./icons";

/** Card row (`header`) with a chevron that toggles a details panel (`children`). */
export function ExpandableCard({ header, className, children }: { header: ReactNode; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className={cn("rounded-xl border bg-white", className)}>
      <div className="flex items-start gap-2 p-4">
        <div className="min-w-0 flex-1">{header}</div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? "Masquer les détails" : "Afficher les détails"}
          onClick={() => setOpen((o) => !o)}
          className="shrink-0 rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
        >
          <Icon name="chevron" className={cn("size-5 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      <div id={panelId} hidden={!open} className="border-t border-slate-100 px-4 py-4">{open && children}</div>
    </div>
  );
}
