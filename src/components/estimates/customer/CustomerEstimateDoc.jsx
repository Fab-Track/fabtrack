import React from "react";
import SignBlock from "./SignBlock";
import DocHeader from "./DocHeader";
import LineItemsTable from "./LineItemsTable";
import StylePhoto from "./StylePhoto";
import ScopeBlock from "./ScopeBlock";
import DocTotals from "./DocTotals";
import PaymentSchedule from "./PaymentSchedule";

// Single customer layout used by the Customer view toggle, the share page and (as data) the PDF.
// Order is fixed: line items -> totals -> payment schedule -> agreement/signature.
export default function CustomerEstimateDoc({ doc, onSign, preview, pending, error }) {
  return (
    <div className="space-y-4 max-w-4xl mx-auto w-full">
      <div className="bg-card border rounded-xl p-6 md:p-7">
        <DocHeader doc={doc} />
        <StylePhoto doc={doc} />
        <LineItemsTable lines={doc.lines} />
        <ScopeBlock items={doc.inclusions || []} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <DocTotals doc={doc} />
        <PaymentSchedule doc={doc} />
      </div>

      <SignBlock doc={doc} onSign={onSign} preview={preview} pending={pending} error={error} />
    </div>
  );
}