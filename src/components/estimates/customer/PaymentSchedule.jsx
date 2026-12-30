import React from "react";
import { money } from "@/lib/costGroups";

// Deposit and balance off the customer total, on the customer's own payment terms.
export default function PaymentSchedule({ doc }) {
  const rows = [
    { label: `${doc.deposit_pct}% deposit to schedule`, value: money(doc.deposit) },
    { label: `Balance on completion · ${doc.terms}`, value: money(doc.balance) },
  ];

  return (
    <div className="bg-card border rounded-xl p-5">
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Payment schedule</h3>
      <div className="mt-2 divide-y">
        {rows.map((r) => (
          <div key={r.label} className="flex justify-between gap-4 py-2 text-sm">
            <span>{r.label}</span>
            <span className="font-mono font-semibold whitespace-nowrap">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}