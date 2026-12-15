import React from "react";
import { ChevronRight, TrendingUp } from "lucide-react";
import { formatMoney } from "@/lib/jobMoneyFlow";

export default function MoneyFlowStrip({ totals, subs }) {
  const { counts, segments, notInvoiced } = totals;

  const tiles = [
    {
      key: "estimated",
      label: "Estimated",
      value: totals.estimated,
      sub: subs?.estimated ?? `${counts.estimates} approved estimate${counts.estimates === 1 ? "" : "s"}`,
      tone: "text-foreground",
    },
    {
      key: "invoiced",
      label: "Invoiced",
      value: totals.invoiced,
      sub: subs?.invoiced ?? `${counts.invoices} invoice${counts.invoices === 1 ? "" : "s"}`,
      tone: "text-foreground",
    },
    {
      key: "paid",
      label: "Paid",
      value: totals.paid,
      sub: subs?.paid ?? `${counts.payments} payment${counts.payments === 1 ? "" : "s"} received`,
      tone: "text-emerald-600",
    },
    {
      key: "balance",
      label: "Balance",
      value: totals.balance,
      sub: subs?.balance ?? (totals.balance > 0 ? "Still owed on invoices" : "Nothing outstanding"),
      tone: totals.balance > 0 ? "text-amber-600" : "text-emerald-600",
    },
  ];

  return (
    <div className="bg-card border rounded-xl p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-sm flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-muted-foreground" />
          Job Money Flow
        </h3>
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">This job only</span>
      </div>

      <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap lg:items-stretch gap-3">
        {tiles.map((tile, i) => (
          <React.Fragment key={tile.key}>
            {i > 0 && (
              <ChevronRight className="hidden lg:block w-4 h-4 text-muted-foreground/40 self-center shrink-0" />
            )}
            <div className="flex-1 min-w-[150px] rounded-lg border bg-background/60 px-4 py-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{tile.label}</p>
              <p className={`text-xl font-bold tabular-nums mt-0.5 ${tile.tone}`}>{formatMoney(tile.value)}</p>
              <p className="text-xs text-muted-foreground mt-0.5 truncate">{tile.sub}</p>
            </div>
          </React.Fragment>
        ))}
      </div>

      <div className="mt-4">
        <div className="h-2 w-full rounded-full bg-muted overflow-hidden flex">
          <div className="bg-emerald-500" style={{ width: `${segments.paid}%` }} />
          <div className="bg-amber-400" style={{ width: `${segments.unpaid}%` }} />
          <div className="bg-muted-foreground/25" style={{ width: `${segments.notInvoiced}%` }} />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 mt-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Paid {formatMoney(totals.paid)}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400" /> Invoiced, unpaid {formatMoney(totals.balance)}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-muted-foreground/25" /> Not yet invoiced {formatMoney(notInvoiced)}
          </span>
        </div>
      </div>
    </div>
  );
}