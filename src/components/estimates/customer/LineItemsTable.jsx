import React from "react";
import { money } from "@/lib/costGroups";

const th = "text-[11px] font-bold uppercase tracking-wider text-muted-foreground";

// The install-location column only exists when at least one visible line has one.
export default function LineItemsTable({ lines = [] }) {
  const showLoc = lines.some((l) => (l.location || "").trim());
  const cols = showLoc ? "2.4fr 1.3fr 0.7fr 1fr" : "2.6fr 0.7fr 1fr";

  return (
    <div className="mt-5 overflow-x-auto">
      <div style={{ minWidth: showLoc ? 560 : 420 }}>
        <div className="grid gap-3 px-3 py-2 bg-muted/50 border-b" style={{ gridTemplateColumns: cols }}>
          <span className={th}>Description</span>
          {showLoc && <span className={th}>Install location</span>}
          <span className={`${th} text-right`}>Qty</span>
          <span className={`${th} text-right`}>Amount</span>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid gap-3 px-3 py-3 border-b text-sm items-start" style={{ gridTemplateColumns: cols }}>
            <div>
              <p className="font-bold">{l.name}</p>
              {l.description && <p className="text-muted-foreground text-[13px]">{l.description}</p>}
            </div>
            {showLoc && <span>{l.location}</span>}
            <span className="text-right font-mono">{l.qty == null ? "" : `${l.qty} ${l.unit || ""}`.trim()}</span>
            <span className="text-right font-mono font-bold">{money(l.amount)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}