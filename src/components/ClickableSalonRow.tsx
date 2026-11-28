"use client";

import { useRouter } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";

const INTERACTIVE_SELECTOR = "a, button, input, select, textarea, label, summary, [role='button'], [data-stop-row-click]";

export function ClickableSalonRow({
  href,
  className = "cursor-pointer hover:bg-slate-50 transition-colors",
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();

  function handleClick(e: MouseEvent<HTMLTableRowElement>) {
    if (e.defaultPrevented) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    const selection = window.getSelection()?.toString();
    if (selection && selection.length > 0) return;

    if (e.metaKey || e.ctrlKey) {
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(href);
  }

  return (
    <tr onClick={handleClick} className={className}>
      {children}
    </tr>
  );
}
