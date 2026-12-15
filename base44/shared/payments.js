// Shared payment helpers.
// An invoice's paid amount is the sum of its Payment records; balance is total − paid.
// For invoices that have Payment records, the status follows the money: fully covered → Paid,
// no longer covered → reopened to Unpaid. Invoices with no payments are left exactly as they are
// (their status and paid_date are set by hand), which is why this only runs from payment writes.

export function sumPayments(payments = []) {
  const total = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  return Number(total.toFixed(2));
}

// Latest payment date on the invoice; falls back to today when no payment carries one.
function latestPaymentDate(payments = []) {
  const dates = payments.map((p) => p.payment_date).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : new Date().toISOString().split('T')[0];
}

/**
 * Recompute an invoice's amount_paid / balance_due / status from its Payment records.
 * Uses the service role: payments are written only by backend functions.
 */
export async function recomputeInvoicePaid(base44, invoiceId) {
  const page = await base44.asServiceRole.entities.Payment.filter(
    { invoice_id: invoiceId },
    { limit: 500 }
  );
  const payments = page.items || [];

  const invoice = await base44.asServiceRole.entities.Invoice.get(invoiceId);
  const total = Number(invoice?.total || 0);
  const amountPaid = sumPayments(payments);
  const balanceDue = Number((total - amountPaid).toFixed(2));

  const patch = { amount_paid: amountPaid, balance_due: balanceDue };

  if (payments.length > 0) {
    if (balanceDue <= 0) {
      patch.status = 'Paid';
      patch.paid_date = latestPaymentDate(payments);
    } else if (invoice?.status === 'Paid') {
      // A payment was removed (or reduced): the invoice is owed money again.
      // Overdue is left alone on partial payments.
      patch.status = 'Unpaid';
      patch.paid_date = null;
    }
  }

  await base44.asServiceRole.entities.Invoice.update(invoiceId, patch);

  return {
    amount_paid: amountPaid,
    balance_due: balanceDue,
    payment_count: payments.length,
    status: patch.status ?? invoice?.status ?? null,
  };
}