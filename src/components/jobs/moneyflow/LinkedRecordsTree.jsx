import React, { useMemo, useState } from "react";
import { Link2, ChevronsDownUp, ChevronsUpDown, ChevronRight, Receipt, FileDiff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/jobMoneyFlow";
import EstimateNode from "@/components/jobs/moneyflow/EstimateNode";
import InvoiceNode from "@/components/jobs/moneyflow/InvoiceNode";
import ChangeOrderRow from "@/components/jobs/moneyflow/ChangeOrderRow";

export default function LinkedRecordsTree({
  estimates = [],
  unlinkedInvoices = [],
  changeOrders = [],
  onOpenEstimate,
  onOpenInvoice,
  onOpenChangeOrder,
  defaultOpenAll = false,
}) {
  const allInvoiceIds = useMemo(
    () => [
      ...estimates.flatMap((e) => (e.invoices || []).map((i) => i.id)),
      ...unlinkedInvoices.map((i) => i.id),
    ],
    [estimates, unlinkedInvoices]
  );

  const [openEstimates, setOpenEstimates] = useState(
    () => new Set(defaultOpenAll ? estimates.map((e) => e.id) : estimates.slice(0, 1).map((e) => e.id))
  );
  const [openInvoices, setOpenInvoices] = useState(
    () => new Set(defaultOpenAll ? allInvoiceIds : allInvoiceIds.slice(0, 1))
  );
  const [openUnlinked, setOpenUnlinked] = useState(
    defaultOpenAll || (estimates.length === 0 && unlinkedInvoices.length > 0)
  );

  const nothingToShow = estimates.length === 0 && unlinkedInvoices.length === 0 && changeOrders.length === 0;
  const allOpen =
    !nothingToShow &&
    openEstimates.size === estimates.length &&
    openInvoices.size === allInvoiceIds.length &&
    (unlinkedInvoices.length === 0 || openUnlinked);

  function toggle(setter, id) {
    setter((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (allOpen) {
      setOpenEstimates(new Set());
      setOpenInvoices(new Set());
      setOpenUnlinked(false);
    } else {
      setOpenEstimates(new Set(estimates.map((e) => e.id)));
      setOpenInvoices(new Set(allInvoiceIds));
      setOpenUnlinked(true);
    }
  }

  const unlinkedTotal = unlinkedInvoices.reduce((s, i) => s + (i.total || 0), 0);

  return (
    <div className="bg-card border rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b bg-muted/20">
        <h3 className="font-semibold text-sm flex items-center gap-2">
          <Link2 className="w-4 h-4 text-muted-foreground" />
          Linked Records
        </h3>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-xs text-muted-foreground">Estimate → Invoice → Payment</span>
          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={toggleAll}>
            {allOpen ? <ChevronsDownUp className="w-3.5 h-3.5" /> : <ChevronsUpDown className="w-3.5 h-3.5" />}
            {allOpen ? "Collapse all" : "Expand all"}
          </Button>
        </div>
      </div>

      {nothingToShow ? (
        <p className="px-4 py-6 text-sm text-muted-foreground text-center">
          No estimates, invoices or change orders on this job yet.
        </p>
      ) : (
        <div className="divide-y">
          {estimates.map((estimate) => (
            <EstimateNode
              key={estimate.id}
              estimate={estimate}
              open={openEstimates.has(estimate.id)}
              onToggle={() => toggle(setOpenEstimates, estimate.id)}
              openInvoices={openInvoices}
              onToggleInvoice={(id) => toggle(setOpenInvoices, id)}
              onOpenEstimate={onOpenEstimate}
              onOpenInvoice={onOpenInvoice}
            />
          ))}

          {unlinkedInvoices.length > 0 && (
            <div>
              <div className="flex items-center gap-3 px-4 py-2.5 bg-muted/10">
                <button
                  type="button"
                  onClick={() => setOpenUnlinked((o) => !o)}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left"
                >
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform ${openUnlinked ? "rotate-90" : ""}`}
                  />
                  <Receipt className="w-4 h-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">Unlinked invoices</p>
                    <p className="text-xs text-muted-foreground">
                      No source estimate linked — shown here so they stay visible
                    </p>
                  </div>
                </button>
                <span className="text-sm font-semibold tabular-nums shrink-0">{formatMoney(unlinkedTotal)}</span>
              </div>
              {openUnlinked && (
                <div className="ml-6 border-l pl-3">
                  {unlinkedInvoices.map((invoice) => (
                    <InvoiceNode
                      key={invoice.id}
                      invoice={invoice}
                      open={openInvoices.has(invoice.id)}
                      onToggle={() => toggle(setOpenInvoices, invoice.id)}
                      onOpen={onOpenInvoice}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {changeOrders.length > 0 && (
            <div>
              <div className="flex items-center gap-2 px-4 py-2 bg-muted/10 text-[11px] uppercase tracking-wide text-muted-foreground">
                <FileDiff className="w-3.5 h-3.5" /> Change orders
              </div>
              {changeOrders.map((co) => (
                <ChangeOrderRow key={co.id} changeOrder={co} onOpen={onOpenChangeOrder} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}