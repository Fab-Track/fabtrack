import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { getQboContext, qboQuery, fetchQboInvoice, derivePaymentState } from '../../shared/qbo.js';
import { recomputeInvoicePaid } from '../../shared/payments.js';

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const ctx = await getQboContext(base44);

    // ── Cursor: last time we polled QuickBooks ──
    const settingsRows = await base44.asServiceRole.entities.AppSettings.filter({ setting_key: 'qbo_sync' });
    let settings = settingsRows[0] || null;
    const since = settings?.qbo_last_poll_at
      || new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const pollStartedAt = new Date().toISOString();

    // ── Payments created/updated since the cursor ──
    const { Payment: payments = [] } = await qboQuery(
      ctx,
      `select * from Payment where MetaData.LastUpdatedTime > '${since}' maxresults 500`
    );

    const touchedInvoiceIds = new Set();
    for (const payment of payments) {
      for (const line of payment.Line || []) {
        for (const txn of line.LinkedTxn || []) {
          if (txn.TxnType === 'Invoice' && txn.TxnId) touchedInvoiceIds.add(String(txn.TxnId));
        }
      }
    }

    // QBO payments grouped by the invoice they were applied to, so the Payment mirror below
    // is a map lookup inside the existing invoice loop.
    const paymentsByQboInvoiceId = new Map();
    for (const payment of payments) {
      const qboPaymentId = String(payment.Id || '');
      if (!qboPaymentId) continue;
      for (const line of payment.Line || []) {
        for (const txn of line.LinkedTxn || []) {
          if (txn.TxnType !== 'Invoice' || !txn.TxnId) continue;
          const key = String(txn.TxnId);
          if (!paymentsByQboInvoiceId.has(key)) paymentsByQboInvoiceId.set(key, []);
          paymentsByQboInvoiceId.get(key).push({
            qboPaymentId,
            amount: Number(line.Amount || 0),
            payment_date: payment.TxnDate || null,
            payment_method: payment.PaymentMethodRef?.name || 'QuickBooks Online (QBO)',
            reference_number: payment.PaymentRefNum || payment.DocNumber || null,
          });
        }
      }
    }
    const syncedAt = new Date().toISOString();
    let paymentsWritten = 0;

    let updated = 0;
    for (const qboInvoiceId of touchedInvoiceIds) {
      const matches = await base44.asServiceRole.entities.Invoice.filter({ qbo_invoice_id: qboInvoiceId });
      if (!matches.length) continue;

      const qboInvoice = await fetchQboInvoice(ctx, qboInvoiceId);
      if (!qboInvoice) continue;
      const state = derivePaymentState(qboInvoice);

      for (const inv of matches) {
        // QuickBooks-only fields: QBO stays the source for its own status snapshot.
        const patch = {
          qbo_payment_status: state.status,
          qbo_balance: Number(state.balance.toFixed(2)),
          qbo_sync_token: qboInvoice.SyncToken,
        };
        if ((state.status === 'Paid' || state.status === 'Partial') && !inv.payment_method) {
          patch.payment_method = 'QuickBooks Online (QBO)';
        }
        await base44.asServiceRole.entities.Invoice.update(inv.id, patch);

        // ── Mirror each QBO payment onto this invoice as a Payment record ──
        // Idempotent on qbo_payment_id, so the 15-minute cadence never duplicates one.
        for (const qboPay of paymentsByQboInvoiceId.get(qboInvoiceId) || []) {
          const existingList = await base44.asServiceRole.entities.Payment.filter({
            qbo_payment_id: qboPay.qboPaymentId,
            invoice_id: inv.id,
          });
          const existing = (existingList || [])[0];

          const payload = {
            organization_id: inv.organization_id,
            invoice_id: inv.id,
            job_id: inv.job_id || null,
            customer_id: inv.customer_id || null,
            amount: Number(qboPay.amount.toFixed(2)),
            payment_method: qboPay.payment_method,
            payment_date: qboPay.payment_date,
            reference_number: qboPay.reference_number,
            qbo_payment_id: qboPay.qboPaymentId,
            qbo_sync_status: 'synced',
            qbo_synced_at: syncedAt,
          };

          if (existing) {
            await base44.asServiceRole.entities.Payment.update(existing.id, payload);
          } else {
            await base44.asServiceRole.entities.Payment.create(payload);
          }
          paymentsWritten++;
        }

        // Payment records are the single source of truth for money on the invoice:
        // amount_paid, balance_due, status and paid_date all derive from them.
        if ((paymentsByQboInvoiceId.get(qboInvoiceId) || []).length) {
          await recomputeInvoicePaid(base44, inv.id);
        }
        updated++;
      }
    }

    // ── Advance the cursor ──
    if (settings) {
      await base44.asServiceRole.entities.AppSettings.update(settings.id, { qbo_last_poll_at: pollStartedAt });
    } else {
      const orgs = await base44.asServiceRole.entities.Organization.list('-created_date', 1);
      if (orgs[0]) {
        await base44.asServiceRole.entities.AppSettings.create({
          setting_key: 'qbo_sync',
          organization_id: orgs[0].id,
          qbo_last_poll_at: pollStartedAt,
        });
      }
    }

    return Response.json({
      ok: true,
      payments_seen: payments.length,
      payments_written: paymentsWritten,
      invoices_updated: updated,
      polled_since: since,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}