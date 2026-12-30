import React from "react";
import { Check } from "lucide-react";

// Read-only "Included" list on the customer estimate. Hidden when there is nothing to say.
export default function ScopeBlock({ items = [] }) {
  const list = items.filter((s) => (s || "").trim());
  if (!list.length) return null;

  return (
    <div className="mt-5 rounded-lg border bg-muted/20 p-4">
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Included</h3>
      <ul className="mt-2 grid sm:grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
        {list.map((s, i) => (
          <li key={i} className="flex items-start gap-2">
            <Check className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" />
            <span>{s}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}