import React from "react";
import { ChevronRight, FileText, ArrowUpRight } from "lucide-react";
import { formatMoney } from "@/lib/jobMoneyFlow";
import StatusPill from "@/components/jobs/moneyflow/StatusPill";
import InvoiceNode from "@/components/jobs/moneyflow/InvoiceNode";

export default function EstimateNode({
  estimate,
  open,
  onToggle,
  openInvoices,
  onToggleInvoice,
  onOpenEstimate,
  onOpenInvoice,
}) {
  const invoices = estimate.invoices || [];
  const number = estimate.estimate_number || `#${(estimate.id || "").slice(-6).toUpperCase()}`;
  const statusLine = estimate.approved_date ? `Approved ${estimate.approved_date}` : estimate.status || "Estimate";

  return (
    <div>
      <div className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30">
        <button type="button" onClick={onToggle} className="flex items-center gap-3 flex-1 min-w-0 text-left">
          <ChevronRight
            className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
          />
          <FileText className="w-4 h-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-mono font-medium">{number}</span>
              <StatusPill status={estimate.status} />
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {statusLine} · {invoices.length} invoice{invoices.length === 1 ? "" : "s"}
            </p>
          </div>
        </button>
        <span className="text-sm font-semibold tabular-nums shrink-0">{formatMoney(estimate.total)}</span>
        <button
          type="button"
          title="Opens the full estimate"
          onClick={() => onOpenEstimate?.(estimate)}
          className="p-1.5 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted shrink-0"
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {open && (
        <div className="ml-6 border-l pl-3">
          {invoices.length === 0 ? (
            <p className="px-4 py-2 text-xs italic text-muted-foreground">
              No invoices yet — this estimate has not been invoiced.
            </p>
          ) : (
            invoices.map((invoice) => (
              <InvoiceNode
                key={invoice.id}
                invoice={invoice}
                open={openInvoices.has(invoice.id)}
                onToggle={() => onToggleInvoice(invoice.id)}
                onOpen={onOpenInvoice}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}