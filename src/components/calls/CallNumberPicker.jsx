import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatPhoneDisplay } from "@/lib/phoneFormat";

// Quick picker shown when a customer has more than one number on file.
export default function CallNumberPicker({ open, onOpenChange, numbers = [], customerName, onPick }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Which number should we call?</DialogTitle>
        </DialogHeader>
        <div className="space-y-1.5">
          {numbers.map((n) => (
            <button
              key={n.e164}
              onClick={() => onPick(n.e164)}
              className="w-full text-left px-3 py-2.5 rounded-md border hover:bg-muted transition-colors"
            >
              <span className="text-sm font-medium">{n.label || customerName || "Contact"}</span>
              <span className="text-sm text-muted-foreground"> — {formatPhoneDisplay(n.e164)}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}