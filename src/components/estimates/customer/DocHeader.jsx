import React from "react";
import { format, parseISO, isValid } from "date-fns";

// "yyyy-MM-dd" (or an ISO timestamp) -> "December 30, 2026"; anything unparseable -> "".
export function fmtDocDate(v) {
  if (!v) return "";
  const d = parseISO(v);
  return isValid(d) ? format(d, "MMMM d, yyyy") : "";
}

export default function DocHeader({ doc }) {
  const b = doc.business || {};
  const contact = [b.phone, b.email].filter(Boolean);
  const issued = fmtDocDate(doc.estimate_date);
  const validThrough = fmtDocDate(doc.expiration_date);
  const validLine = validThrough ? `Valid through ${validThrough}` : doc.valid_days ? `Valid ${doc.valid_days} days` : "";

  return (
    <div className="flex justify-between gap-6 flex-wrap pb-5 border-b">
      <div>
        <h2 className="text-2xl font-bold">{b.name}</h2>
        {b.address && <p className="text-sm text-muted-foreground mt-0.5">{b.address}</p>}
        {contact.length > 0 && <p className="text-sm text-muted-foreground mt-1">Questions? {contact.join(" · ")}</p>}
      </div>
      <div className="text-right text-sm font-mono space-y-0.5">
        <p className="font-semibold">{doc.estimate_number}</p>
        {issued && <p className="text-muted-foreground">Date {issued}</p>}
        {validLine && <p className="text-muted-foreground">{validLine}</p>}
      </div>
    </div>
  );
}