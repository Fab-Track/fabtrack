import React from "react";
import { money } from "@/lib/costGroups";

const Untracked = () => <span className="font-mono text-muted-foreground">Not tracked</span>;

// An estimate whose lines carry no cost breakdown has no basis for profit, so it says so
// instead of printing $0.00 / 0.0% (which reads like a real, terrible margin).
export default function ProfitCard({ hard, price, tracked = true }) {
  const profit = price - hard;
  const pct = price > 0 ? (profit / price) * 100 : 0;
  return (
    <div className="bg-card border rounded-xl p-5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-3">Internal — job profit</p>
      <div className="flex justify-between py-1"><span>Hard cost</span>{tracked ? <span className="font-mono">{money(hard)}</span> : <Untracked />}</div>
      <div className="flex justify-between py-1"><span>Profit</span>{tracked ? <span className="font-mono">{money(profit)}</span> : <Untracked />}</div>
      <div className="flex justify-between items-baseline py-1">
        <span className="font-bold">Margin on calculated lines</span>
        {tracked
          ? <span className="font-mono text-2xl font-bold text-primary">{pct.toFixed(1)}%</span>
          : <span className="font-mono text-lg font-bold text-muted-foreground">Not tracked</span>}
      </div>
      <p className="text-xs text-muted-foreground mt-2">
        {tracked
          ? "Railing and fuel only; fixed-price add-ons are excluded. Costs are saved onto the estimate when sent, so later catalog changes won't alter it."
          : "These lines carry no cost breakdown, so profit isn't tracked. Lines added from the catalog restore it."}
      </p>
    </div>
  );
}