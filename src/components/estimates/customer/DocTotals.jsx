import React from "react";
import { money } from "@/lib/costGroups";

export default function DocTotals({ doc }) {
  return (
    <div className="bg-card border rounded-xl p-5">
      <div className="flex justify-between text-sm"><span>Subtotal</span><span className="font-mono">{money(doc.subtotal)}</span></div>
      <div className="border-t my-2" />
      <div className="flex justify-between items-baseline py-1"><span className="font-bold">Total</span><span className="font-mono text-3xl font-bold">{money(doc.total)}</span></div>
    </div>
  );
}