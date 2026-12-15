import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, FlaskConical, MapPin, User, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { MOCK_JOB, MOCK_ESTIMATES } from "@/components/jobs/moneyflow/mockJobMoneyFlow";
import { computeMoneyFlow } from "@/lib/jobMoneyFlow";
import MoneyFlowStrip from "@/components/jobs/moneyflow/MoneyFlowStrip";
import LinkedRecordsTree from "@/components/jobs/moneyflow/LinkedRecordsTree";

export default function JobMoneyFlowMockup() {
  const totals = useMemo(() => {
    const invoices = MOCK_ESTIMATES.flatMap((e) => e.invoices || []);
    const payments = invoices.flatMap((i) => i.payments || []);
    return computeMoneyFlow({ estimates: MOCK_ESTIMATES, invoices, payments });
  }, []);

  return (
    <div className="p-4 md:p-6 max-w-[1200px] mx-auto">
      <Link
        to="/jobs"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Job Board
      </Link>

      {/* Mockup banner */}
      <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4">
        <FlaskConical className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
        <div>
          <p className="text-sm font-semibold text-amber-900">Layout mockup — sample data</p>
          <p className="text-xs text-amber-800">
            Nothing on this page is wired to live records. Approve the layout and it gets built onto the job page.
          </p>
        </div>
      </div>

      {/* Mock job header, matching the real job page */}
      <div className="bg-card rounded-xl border p-5 mb-4">
        <div className="flex items-center gap-3 mb-1 flex-wrap">
          <span className="text-sm font-mono text-muted-foreground">{MOCK_JOB.job_number}</span>
          <Badge variant="outline" className="text-xs">{MOCK_JOB.pipeline_board} Board</Badge>
          <Badge className="text-xs bg-muted text-muted-foreground">{MOCK_JOB.stage}</Badge>
        </div>
        <h1 className="text-xl font-bold">{MOCK_JOB.job_name}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><User className="w-3 h-3" /> {MOCK_JOB.customer_name}</span>
          <span className="flex items-center gap-1.5"><MapPin className="w-3 h-3" /> {MOCK_JOB.site_address}</span>
        </div>
      </div>

      <div className="space-y-4">
        <MoneyFlowStrip totals={totals} />
        <LinkedRecordsTree estimates={MOCK_ESTIMATES} />
      </div>

      {/* Build notes */}
      <div className="flex items-start gap-3 bg-card border rounded-xl px-4 py-3 mt-4">
        <Info className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
        <div className="text-xs text-muted-foreground space-y-1">
          <p>
            <span className="font-medium text-foreground">Placement:</span> strip sits under the job header, above the tabs.
            The linked-records tree is its own card beneath it.
          </p>
          <p>
            <span className="font-medium text-foreground">Totals:</span> Estimated = approved estimates · Invoiced = invoices ·
            Paid = payments · Balance = invoiced minus paid, so it reconciles with invoice balances.
          </p>
          <p>
            <span className="font-medium text-foreground">Links:</span> estimates fan out to invoices through
            source_estimate_id, invoices fan out to payments through invoice_id. Every row opens the real record.
          </p>
        </div>
      </div>
    </div>
  );
}