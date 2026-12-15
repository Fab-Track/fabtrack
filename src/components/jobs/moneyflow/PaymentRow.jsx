import React from "react";
import { CreditCard, CheckCircle2 } from "lucide-react";
import { formatMoney } from "@/lib/jobMoneyFlow";

const fmtDate = (d) => {
  if (!d) return "—";
  const parsed = new Date(`${d}T00:00:00`);
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export default function PaymentRow({ payment }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/20">
      <CreditCard className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
      <div className="flex-1 min-w-0">
        <p className="text-sm truncate">
          <span className="font-medium">{payment.reference_number || "Payment"}</span>
          <span className="text-muted-foreground"> · {payment.payment_method}</span>
        </p>
        <p className="text-xs text-muted-foreground">{fmtDate(payment.payment_date)}</p>
      </div>
      {payment.qbo_sync_status === "synced" && (
        <span className="hidden sm:flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
          <CheckCircle2 className="w-3 h-3" /> QuickBooks
        </span>
      )}
      <span className="text-sm font-semibold tabular-nums text-emerald-600">
        {formatMoney(payment.amount)}
      </span>
    </div>
  );
}