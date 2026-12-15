import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Skeleton } from "@/components/ui/skeleton";
import MoneyFlowStrip from "@/components/jobs/moneyflow/MoneyFlowStrip";
import LinkedRecordsTree from "@/components/jobs/moneyflow/LinkedRecordsTree";

const isSuperseded = (est) => /superseded/i.test(est.notes || "");

/**
 * JobMoneyFlowPanel — read-only money flow for one job.
 * Estimated = approved, non-superseded estimates + approved change orders.
 * Invoiced = invoice totals. Paid = invoice amount_paid. Balance = invoiced − paid.
 * Groups each invoice under its source estimate; unlinked invoices stay visible.
 */
export default function JobMoneyFlowPanel({ job }) {
  const navigate = useNavigate();
  const orgId = job.organization_id;

  const estimatesQ = useQuery({
    queryKey: ["job-money-flow", job.id, "estimates"],
    enabled: !!job.id && !!orgId,
    queryFn: async () => {
      const page = await base44.entities.Estimate.filter(
        { job_id: job.id, organization_id: orgId },
        { sort: "-created_date", limit: 200 }
      );
      return page.items ?? [];
    },
  });

  const invoicesQ = useQuery({
    queryKey: ["job-money-flow", job.id, "invoices"],
    enabled: !!job.id && !!orgId,
    queryFn: async () => {
      const page = await base44.entities.Invoice.filter(
        { job_id: job.id, organization_id: orgId },
        { sort: "-created_date", limit: 200 }
      );
      return page.items ?? [];
    },
  });

  const changeOrdersQ = useQuery({
    queryKey: ["job-money-flow", job.id, "changeOrders"],
    enabled: !!job.id && !!orgId,
    queryFn: async () => {
      const page = await base44.entities.ChangeOrder.filter(
        { job_id: job.id, organization_id: orgId },
        { sort: "-created_date", limit: 100 }
      );
      return page.items ?? [];
    },
  });

  const estimates = estimatesQ.data ?? [];
  const invoices = invoicesQ.data ?? [];
  const changeOrders = changeOrdersQ.data ?? [];
  const invoiceIds = useMemo(() => invoices.map((i) => i.id), [invoices]);

  const paymentsQ = useQuery({
    queryKey: ["job-money-flow", job.id, "payments", invoiceIds.length],
    enabled: !!orgId && invoiceIds.length > 0,
    queryFn: async () => {
      const page = await base44.entities.Payment.filter(
        { organization_id: orgId, invoice_id: { $in: invoiceIds } },
        { sort: "-payment_date", limit: 500 }
      );
      return page.items ?? [];
    },
  });
  const payments = paymentsQ.data ?? [];

  const totals = useMemo(() => {
    const approvedEstimates = estimates.filter((e) => (e.approved_date || e.approved_at) && !isSuperseded(e));
    const approvedCOs = changeOrders.filter((co) => co.status === "Approved");

    const estimated =
      approvedEstimates.reduce((s, e) => s + (e.total || 0), 0) +
      approvedCOs.reduce((s, co) => s + (co.cost_impact || 0), 0);
    const invoiced = invoices.reduce((s, i) => s + (i.total || 0), 0);
    const paid = invoices.reduce((s, i) => s + (i.amount_paid || 0), 0);
    const balance = invoiced - paid;
    const notInvoiced = Math.max(estimated - invoiced, 0);
    const base = estimated || invoiced || 1;

    return {
      estimated,
      invoiced,
      paid,
      balance,
      notInvoiced,
      approvedEstimates,
      approvedCOs,
      counts: { estimates: approvedEstimates.length, invoices: invoices.length, payments: payments.length },
      segments: {
        paid: (paid / base) * 100,
        unpaid: (Math.max(balance, 0) / base) * 100,
        notInvoiced: (notInvoiced / base) * 100,
      },
    };
  }, [estimates, invoices, changeOrders, payments]);

  const tree = useMemo(() => {
    const paymentsByInvoice = {};
    for (const p of payments) {
      if (!p.invoice_id) continue;
      (paymentsByInvoice[p.invoice_id] = paymentsByInvoice[p.invoice_id] || []).push(p);
    }
    const estimateIds = new Set(estimates.map((e) => e.id));
    const byEstimate = {};
    const unlinked = [];

    for (const inv of invoices) {
      const withPayments = { ...inv, payments: paymentsByInvoice[inv.id] || [] };
      if (inv.source_estimate_id && estimateIds.has(inv.source_estimate_id)) {
        (byEstimate[inv.source_estimate_id] = byEstimate[inv.source_estimate_id] || []).push(withPayments);
      } else {
        unlinked.push(withPayments);
      }
    }

    return {
      estimates: estimates.map((e) => ({ ...e, invoices: byEstimate[e.id] || [] })),
      unlinkedInvoices: unlinked,
    };
  }, [estimates, invoices, payments]);

  // An invoice counts as paid only when it is fully covered — a partial payment is not "paid".
  const isFullyPaid = (inv) => {
    const total = Number(inv.total || 0);
    return total > 0 && Number(inv.balance_due || 0) <= 0 && Number(inv.amount_paid || 0) >= total;
  };
  const paidInvoiceCount = invoices.filter(isFullyPaid).length;
  const subs = {
    estimated: `${totals.counts.estimates} approved estimate${totals.counts.estimates === 1 ? "" : "s"}${
      totals.approvedCOs.length ? ` + ${totals.approvedCOs.length} change order${totals.approvedCOs.length === 1 ? "" : "s"}` : ""
    }`,
    paid: `${paidInvoiceCount} invoice${paidInvoiceCount === 1 ? "" : "s"} paid`,
  };

  function openInvoice(inv) {
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "documents");
    params.delete("change_order");
    params.set("invoice", inv.id);
    navigate(`/jobs/${job.id}?${params.toString()}`);
  }

  function openChangeOrder(co) {
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "documents");
    params.delete("invoice");
    params.set("change_order", co.id);
    navigate(`/jobs/${job.id}?${params.toString()}`);
  }

  function openEstimate(est) {
    navigate(`/jobs/${job.id}/estimates/${est.id}`);
  }

  if (estimatesQ.isLoading || invoicesQ.isLoading || changeOrdersQ.isLoading || paymentsQ.isLoading) {
    return (
      <div className="space-y-3 mb-4">
        <Skeleton className="h-36 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-3 mb-4">
      <MoneyFlowStrip totals={totals} subs={subs} />
      <LinkedRecordsTree
        estimates={tree.estimates}
        unlinkedInvoices={tree.unlinkedInvoices}
        changeOrders={changeOrders}
        onOpenEstimate={openEstimate}
        onOpenInvoice={openInvoice}
        onOpenChangeOrder={openChangeOrder}
        defaultOpenAll
      />
    </div>
  );
}