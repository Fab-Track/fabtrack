import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import RecordPaymentDialog from "@/components/invoices/RecordPaymentDialog";
import InvoicePaymentRow from "@/components/invoices/InvoicePaymentRow";

const money = (n) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Payments recorded against one invoice. Recording, editing or deleting a payment
 * recalculates the invoice's amount_paid / balance_due on the server.
 */
export default function InvoicePaymentsSection({ invoice, canManage = false, onPaymentsChange }) {
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const { data: payments = [], isLoading } = useQuery({
    queryKey: ["invoice-payments", invoice?.id],
    enabled: !!invoice?.id,
    queryFn: async () => {
      const page = await base44.entities.Payment.filter(
        { invoice_id: invoice.id },
        { sort: "-payment_date", limit: 100 }
      );
      return page.items ?? [];
    },
  });

  useEffect(() => {
    onPaymentsChange?.(payments);
  }, [payments]);

  const paid = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const balance = Number(((invoice?.total || 0) - paid).toFixed(2));

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(payment) {
    setEditing(payment);
    setDialogOpen(true);
  }

  async function handleDelete() {
    const payment = deleting;
    setDeleting(null);
    if (!payment) return;
    try {
      const res = await base44.functions.invoke("managePayment", {
        action: "delete",
        payment_id: payment.id,
      });
      if (res.data?.error) throw new Error(res.data.error);
      qc.invalidateQueries({ queryKey: ["invoice-payments", invoice.id] });
      qc.invalidateQueries({ queryKey: ["job-money-flow", invoice.job_id] });
      qc.invalidateQueries({ queryKey: ["invoices", invoice.job_id] });
      toast.success("Payment deleted");
    } catch (err) {
      toast.error(err?.message || "Could not delete the payment.");
    }
  }

  if (!invoice?.id) return null;

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold">Payments</p>
          <p className="text-[11px] text-muted-foreground">
            {money(paid)} of {money(invoice.total)} paid · {money(Math.max(balance, 0))} remaining
          </p>
        </div>
        {canManage && (
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={openCreate}>
            <Plus className="w-3 h-3" /> Record payment
          </Button>
        )}
      </div>

      {isLoading ? (
        <p className="text-xs text-muted-foreground py-1">Loading…</p>
      ) : payments.length === 0 ? (
        <p className="text-xs text-muted-foreground py-1">No payments recorded yet.</p>
      ) : (
        <div>
          {payments.map((p) => (
            <InvoicePaymentRow
              key={p.id}
              payment={p}
              canManage={canManage}
              onEdit={openEdit}
              onDelete={setDeleting}
            />
          ))}
        </div>
      )}

      <RecordPaymentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        invoice={invoice}
        payment={editing}
        defaultAmount={Math.max(balance, 0)}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this payment?</AlertDialogTitle>
            <AlertDialogDescription>
              {money(deleting?.amount)} will be removed and the invoice's paid amount recalculated.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Delete payment</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}