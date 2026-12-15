export const formatMoney = (n) =>
  `$${Math.abs(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Computes the four job money-flow totals from the job's linked records.
 * Estimates count toward "Estimated" only once approved; Balance is invoiced minus paid,
 * so the strip reconciles with the invoice balances.
 */
export function computeMoneyFlow({ estimates = [], invoices = [], payments = [] }) {
  const approvedEstimates = estimates.filter((e) => e.status === "Approved");

  const estimated = approvedEstimates.reduce((s, e) => s + (e.total || 0), 0);
  const invoiced = invoices.reduce((s, i) => s + (i.total || 0), 0);
  const paid = payments.reduce((s, p) => s + (p.amount || 0), 0);
  const balance = Math.max(invoiced - paid, 0);
  const notInvoiced = Math.max(estimated - invoiced, 0);
  const base = estimated || invoiced || 1;

  return {
    estimated,
    invoiced,
    paid,
    balance,
    notInvoiced,
    counts: {
      estimates: approvedEstimates.length,
      invoices: invoices.length,
      payments: payments.length,
    },
    segments: {
      paid: (paid / base) * 100,
      unpaid: (balance / base) * 100,
      notInvoiced: (notInvoiced / base) * 100,
    },
  };
}