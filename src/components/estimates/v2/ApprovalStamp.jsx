import React from "react";
import { format, parseISO, isValid } from "date-fns";
import { CheckCircle2 } from "lucide-react";

const fmt = (v) => {
  if (!v) return "";
  const d = parseISO(v);
  return isValid(d) ? format(d, "MMM d, yyyy") : "";
};
const fmtStamp = (v) => {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d.getTime()) ? "" : format(d, "MMM d, yyyy h:mm a");
};

// The read-only audit stamp of an approved estimate: who approved it, how, when and the signature.
// A legacy estimate may only carry approved_date and a typed signature, so both fall back.
export default function ApprovalStamp({ stamp, method, approvedDate, signature, printedName }) {
  const when = fmtStamp(stamp?.at) || fmt(approvedDate);
  // A customer e-signature records the signer in customer_printed_name, so fall back to it.
  const byName = stamp?.by_name || printedName || "";
  const methodLabel = stamp?.method || method || "";
  const sig = (signature || "").trim();
  const drawn = /^svg:/i.test(sig);

  if (!byName && !when && !sig && !methodLabel) {
    return <p className="text-sm text-muted-foreground">Approved — no approval details recorded.</p>;
  }

  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        Approved{when ? ` ${when}` : ""}
      </p>
      <div className="mt-1 space-y-0.5 text-xs text-emerald-900/80">
        {byName && <p>Approved by <span className="font-semibold">{byName}</span>{methodLabel ? ` · ${methodLabel}` : ""}</p>}
        {!byName && methodLabel && <p>{methodLabel}</p>}
        {sig && <p>Signature: <span className="font-medium">{drawn ? "drawn on the customer link" : sig}</span></p>}
      </div>
    </div>
  );
}