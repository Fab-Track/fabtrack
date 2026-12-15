import React from "react";
import { FileDiff, ArrowUpRight } from "lucide-react";
import { formatMoney } from "@/lib/jobMoneyFlow";
import StatusPill from "@/components/jobs/moneyflow/StatusPill";

export default function ChangeOrderRow({ changeOrder, onOpen }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/30">
      <FileDiff className="w-4 h-4 shrink-0 text-muted-foreground" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm truncate">{changeOrder.description || "Change order"}</span>
          <StatusPill status={changeOrder.status} />
        </div>
        <p className="text-xs text-muted-foreground">Cost impact</p>
      </div>
      <span className="text-sm font-semibold tabular-nums">{formatMoney(changeOrder.cost_impact)}</span>
      <button
        type="button"
        title="Opens the change order"
        onClick={() => onOpen?.(changeOrder)}
        className="p-1.5 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted shrink-0"
      >
        <ArrowUpRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}