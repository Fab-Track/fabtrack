import React, { useMemo, useState } from "react";
import { Link2, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import EstimateNode from "@/components/jobs/moneyflow/EstimateNode";

export default function LinkedRecordsTree({ estimates }) {
  const allInvoiceIds = useMemo(
    () => estimates.flatMap((e) => (e.invoices || []).map((i) => i.id)),
    [estimates]
  );

  const [openEstimates, setOpenEstimates] = useState(() => new Set(estimates.slice(0, 1).map((e) => e.id)));
  const [openInvoices, setOpenInvoices] = useState(() => new Set(allInvoiceIds.slice(0, 1)));

  const allOpen = openEstimates.size === estimates.length && openInvoices.size === allInvoiceIds.length;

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
    } else {
      setOpenEstimates(new Set(estimates.map((e) => e.id)));
      setOpenInvoices(new Set(allInvoiceIds));
    }
  }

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

      <div className="divide-y">
        {estimates.map((estimate) => (
          <EstimateNode
            key={estimate.id}
            estimate={estimate}
            open={openEstimates.has(estimate.id)}
            onToggle={() => toggle(setOpenEstimates, estimate.id)}
            openInvoices={openInvoices}
            onToggleInvoice={(id) => toggle(setOpenInvoices, id)}
          />
        ))}
      </div>
    </div>
  );
}