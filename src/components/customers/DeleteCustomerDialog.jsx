import React, { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle } from "lucide-react";

// Confirms and performs one customer deletion. The server refuses a customer that still has
// jobs, so that message is surfaced inline instead of the dialog closing.
export default function DeleteCustomerDialog({ customer, open, onOpenChange, onDeleted }) {
  const qc = useQueryClient();
  const [error, setError] = useState(null);

  useEffect(() => { if (open) setError(null); }, [open, customer?.id]);

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await base44.functions.invoke("deleteCustomer", { customer_id: customer.id });
      if (res?.data?.error) throw new Error(res.data.error);
      return res?.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["customers-list"] });
      qc.invalidateQueries({ queryKey: ["commMessages-all"] });
      qc.invalidateQueries({ queryKey: ["callLogs-all"] });
      onOpenChange(false);
      onDeleted?.(customer);
    },
    onError: (e) => setError(e?.response?.data?.error || e?.message || "Could not delete this customer."),
  });

  if (!customer) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!mutation.isPending) onOpenChange(o); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-destructive" /> Delete customer
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <p className="text-sm">
            Permanently delete <span className="font-semibold">{customer.name}</span>? This cannot be undone.
          </p>
          <p className="text-xs text-muted-foreground">
            Their texts, emails and calls stay in Conversations, shown under their phone number.
          </p>
          {error && (
            <p className="text-sm text-destructive bg-destructive/5 border border-destructive/20 rounded-md p-2.5">
              {error}
            </p>
          )}
        </div>

        <div className="flex gap-2 justify-end pt-1">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Deleting…" : "Delete customer"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}