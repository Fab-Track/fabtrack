import React from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ApprovalStamp from "@/components/estimates/v2/ApprovalStamp";

export default function EstimateExtras({ s }) {
  return (
    <div className="space-y-6">
      <div className="bg-card border rounded-xl p-5 grid sm:grid-cols-3 gap-4">
        <div><Label className="text-xs text-muted-foreground">Date</Label><Input type="date" className="h-9 mt-1" value={s.estimateDate} onChange={(e) => s.setEstimateDate(e.target.value)} /></div>
        <div><Label className="text-xs text-muted-foreground">Expiration</Label><Input type="date" className="h-9 mt-1" value={s.expirationDate} onChange={(e) => s.setExpirationDate(e.target.value)} /></div>
        <div>
          <Label className="text-xs text-muted-foreground">Status</Label>
          <Select value={s.status} onValueChange={s.setStatus}>
            <SelectTrigger className="h-9 mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>{["Draft", "Sent", "Approved", "Rejected"].map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-2"><Label className="font-semibold">Notes <span className="text-xs font-normal text-muted-foreground">(visible to customer)</span></Label><Textarea rows={4} value={s.notes} onChange={(e) => s.setNotes(e.target.value)} /></div>
        <div className="space-y-2"><Label className="font-semibold">Internal Notes <span className="text-xs font-normal text-muted-foreground">(team only)</span></Label><Textarea rows={4} placeholder="Not visible to customer…" value={s.internalNotes} onChange={(e) => s.setInternalNotes(e.target.value)} /></div>
      </div>
      {(s.status === "Sent" || s.status === "Approved") && (
        <div className="space-y-3">
          <h3 className="font-semibold">Customer Approval</h3>
          {s.status === "Approved" ? (
            // An approved estimate is history: the stamp is read-only, never an empty method picker.
            <ApprovalStamp stamp={s.approvalStamp} method={s.approvalMethod} approvedDate={s.approvedDate} signature={s.signature} printedName={s.printedName} />
          ) : (
            <>
              {/* Recorded now, before the estimate is approved; afterwards the stamp is read-only. */}
              <div className="max-w-xs space-y-1.5">
                <Label className="text-xs">How is this being approved?</Label>
                <Select value={s.approvalMethod || undefined} onValueChange={s.setApprovalMethod}>
                  <SelectTrigger className="h-9"><SelectValue placeholder="Select approval method…" /></SelectTrigger>
                  <SelectContent>
                    {["Customer Signed", "Verbal Approval", "Email Approval"].map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid md:grid-cols-2 gap-4 max-w-lg">
                <div className="space-y-1.5"><Label className="text-xs">Accepted By</Label>
                  <Input placeholder="Customer name or initials" value={s.signature} onChange={(e) => s.setSignature(e.target.value)} /></div>
                <div className="space-y-1.5"><Label className="text-xs">Accepted Date</Label><Input type="date" value={s.approvedDate} onChange={(e) => s.setApprovedDate(e.target.value)} /></div>
              </div>
              {/* Approve in one explicit step, so the method and signer are recorded before the status flips. */}
              <div className="flex items-center gap-3 flex-wrap">
                <Button size="sm" onClick={s.approve} disabled={!String(s.signature || "").trim() || s.saving}>
                  <CheckCircle2 className="w-4 h-4 mr-1.5" />{s.saving ? "Approving…" : "Approve estimate"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Records {s.approvalMethod || "Customer Signed"} by {s.actorName || "you"} and locks the estimate.
                </p>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}