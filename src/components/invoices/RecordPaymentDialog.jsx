import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export const PAYMENT_METHODS = ["Check", "ACH", "Credit Card", "Stripe", "Cash", "Other"];

const today = () => new Date().toISOString().split("T")[0];

/**
 * Records a manual payment against an invoice (create or edit).
 * Writes go through the managePayment backend function — Payment entity writes are backend-only.
 */
export default function RecordPaymentDialog({ open, onOpenChange, invoice, payment = null, defaultAmount = 0, onSaved }) {
  const qc = useQueryClient();
  const isEdit = !!payment?.id;
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Check");
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAmount(payment ? String(payment.amount ?? "") : (defaultAmount > 0 ? String(defaultAmount.toFixed(2)) : ""));
    setMethod(payment?.payment_method || "Check");
    setDate(payment?.payment_date || today());
    setReference(payment?.reference_number || "");
  }, [open, payment?.id]);

  async function handleSave() {
    const amt = parseFloat(amount);
    if (!(amt > 0)) {
      toast.error("Enter an amount greater than zero.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        action: isEdit ? "update" : "create",
        invoice_id: invoice.id,
        amount: amt,
        payment_method: method,
        payment_date: date,
        reference_number: reference || null,
      };
      if (isEdit) payload.payment_id = payment.id;

      const res = await base44.functions.invoke("managePayment", payload);
      if (res.data?.error) throw new Error(res.data.error);

      qc.invalidateQueries({ queryKey: ["invoice-payments", invoice.id] });
      qc.invalidateQueries({ queryKey: ["job-money-flow", invoice.job_id] });
      qc.invalidateQueries({ queryKey: ["invoices", invoice.job_id] });

      toast.success(isEdit ? "Payment updated" : "Payment recorded");
      onSaved?.(res.data?.totals);
      onOpenChange(false);
    } catch (err) {
      toast.error(err?.message || "Could not save the payment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit payment" : "Record payment"}</DialogTitle>
          <DialogDescription>
            {invoice?.invoice_number || "Invoice"} — total ${(invoice?.total || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Amount</Label>
            <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Method</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Reference</Label>
            <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Check #, transaction id…" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving} className="gap-1.5">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isEdit ? "Save payment" : "Record payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}