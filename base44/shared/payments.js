// Shared payment helpers.
// An invoice's paid amount is the sum of its Payment records; balance is total − paid.
// Invoice status is intentionally NOT touched here — status logic lives elsewhere.

export function sumPayments(payments = []) {
  const total = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  return Number(total.toFixed(2));
}

/**
 * Recompute an invoice's amount_paid / balance_due from its Payment records.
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

  await base44.asServiceRole.entities.Invoice.update(invoiceId, {
    amount_paid: amountPaid,
    balance_due: balanceDue,
  });

  return { amount_paid: amountPaid, balance_due: balanceDue, payment_count: payments.length };
}