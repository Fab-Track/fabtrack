import React from "react";
import { ChevronRight, Receipt, ArrowUpRight } from "lucide-react";
import { formatMoney } from "@/lib/jobMoneyFlow";
import StatusPill from "@/components/jobs/moneyflow/StatusPill";
import PaymentRow from "@/components/jobs/moneyflow/PaymentRow";

export default function InvoiceNode({ invoice, open, onToggle, onOpen }) {
  const payments = invoice.payments || [];
  const number = invoice.invoice_number || `#${(invoice.id || "").slice(-6).toUpperCase()}`;
  const label = invoice.invoice_label || invoice.invoice_type || "Invoice";

  return (
    <div>
      <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/30">
        <button type="button" onClick={onToggle} className="flex items-center gap-3 flex-1 min-w-0 text-left">
          <ChevronRight
            className={`w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
          />
          <Receipt className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-mono">{number}</span>
              <StatusPill status={invoice.status} />
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {label} · {payments.length} payment{payments.length === 1 ? "" : "s"}
            </p>
          </div>
        </button>
        <div className="text-right shrink-0">
          <p className="text-sm font-semibold tabular-nums">{formatMoney(invoice.total)}</p>
          {invoice.amount_paid > 0 && (
            <p className="text-[11px] text-emerald-600 tabular-nums">{formatMoney(invoice.amount_paid)} paid</p>
          )}
        </div>
        <button
          type="button"
          title="Opens the full invoice"
          onClick={() => onOpen?.(invoice)}
          className="p-1.5 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted shrink-0"
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {open && (
        <div className="ml-6 border-l pl-3">
          {payments.length === 0 ? (
            <p className="px-4 py-2 text-xs italic text-muted-foreground">No payments recorded yet.</p>
          ) : (
            payments.map((payment) => <PaymentRow key={payment.id} payment={payment} />)
          )}
        </div>
      )}
    </div>
  );
}