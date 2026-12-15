import React from "react";
import { Button } from "@/components/ui/button";
import { Pencil, Trash2 } from "lucide-react";

const money = (n) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function InvoicePaymentRow({ payment, canManage, onEdit, onDelete }) {
  return (
    <div className="flex items-center gap-3 py-1.5 border-b last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium">{money(payment.amount)}</span>
          <span className="text-xs text-muted-foreground">{payment.payment_method || "—"}</span>
          {payment.payment_date && <span className="text-xs text-muted-foreground">· {payment.payment_date}</span>}
        </div>
        {payment.reference_number && (
          <p className="text-[11px] text-muted-foreground truncate">{payment.reference_number}</p>
        )}
      </div>
      {canManage && (
        <div className="flex items-center gap-1 shrink-0">
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => onEdit(payment)}>
            <Pencil className="w-3 h-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={() => onDelete(payment)}>
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      )}
    </div>
  );
}