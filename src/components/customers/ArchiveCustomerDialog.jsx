import React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Archive } from "lucide-react";
import { toast } from "sonner";

export default function ArchiveCustomerDialog({ customer, open, onOpenChange, onArchived }) {
  const queryClient = useQueryClient();

  const archiveMutation = useMutation({
    mutationFn: () => base44.entities.Customer.update(customer.id, {
      is_archived: true,
      archived_at: new Date().toISOString(),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customers-list"] });
      queryClient.invalidateQueries({ queryKey: ["customer", customer?.id] });
      toast.success(`${customer?.name} archived`);
      onArchived?.();
      onOpenChange?.(false);
    },
    onError: (err) => toast.error(err?.message || "Could not archive this customer."),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Archive className="w-5 h-5 text-muted-foreground" />
            Archive Customer
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            <strong className="text-foreground">{customer?.name}</strong> will be hidden from the
            Customers list. Nothing is deleted: their jobs, estimates, invoices and message history
            stay intact, and you can restore them any time from the Archived filter.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange?.(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={archiveMutation.isPending}
              onClick={() => archiveMutation.mutate()}
            >
              {archiveMutation.isPending ? "Archiving…" : "Archive Customer"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}